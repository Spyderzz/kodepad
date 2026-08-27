/**
 * Rate Limiter Tests
 *
 * These cover the middleware as a security control, not just a header setter:
 * that it actually rejects, that separate buckets do not share a budget, and
 * that a Redis outage behaves as configured.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response, NextFunction } from 'express';

const { zsets, failures } = vi.hoisted(() => ({
  zsets: new Map<string, { score: number; member: string }[]>(),
  failures: { enabled: false },
}));

function guard() {
  if (failures.enabled) throw new Error('ECONNREFUSED redis');
}

vi.mock('../services/redis.js', () => {
  const prune = (key: string, min: number, max: number) => {
    const set = zsets.get(key) ?? [];
    zsets.set(key, set.filter((e) => e.score < min || e.score > max));
  };
  const add = (key: string, score: number, member: string) => {
    const set = zsets.get(key) ?? [];
    set.push({ score, member });
    set.sort((a, b) => a.score - b.score);
    zsets.set(key, set);
  };

  return {
    redis: {
      // Minimal ioredis MULTI: queue thunks, run them at exec(), and return
      // replies in the [error, value] tuple shape ioredis uses.
      multi: () => {
        const ops: (() => unknown)[] = [];
        const chain = {
          zremrangebyscore(key: string, min: number, max: number) {
            ops.push(() => { prune(key, min, max); return 0; });
            return chain;
          },
          zadd(key: string, score: number, member: string) {
            ops.push(() => { add(key, score, member); return 1; });
            return chain;
          },
          zcard(key: string) {
            ops.push(() => (zsets.get(key) ?? []).length);
            return chain;
          },
          expire() {
            ops.push(() => 1);
            return chain;
          },
          async exec() {
            guard();
            return ops.map((op) => [null, op()] as [null, unknown]);
          },
        };
        return chain;
      },
      zrange: vi.fn(async (key: string, start: number, stop: number) => {
        guard();
        const set = zsets.get(key) ?? [];
        return set.slice(start, stop + 1).flatMap((e) => [e.member, String(e.score)]);
      }),
    },
  };
});

vi.mock('../lib/config.js', async () => ({
  config: (await import('./fixtures/config.js')).testConfig,
}));

interface Outcome {
  err: unknown;
  headers: Record<string, string>;
}

/** Run the middleware once and capture whether it passed or rejected. */
function invoke(
  mw: (req: Request, res: Response, next: NextFunction) => Promise<void>,
  req: Partial<Request>,
): Promise<Outcome> {
  return new Promise((resolve) => {
    const headers: Record<string, string> = {};
    const res = { set: (k: string, v: string) => { headers[k] = v; } } as unknown as Response;
    const next = ((err?: unknown) => resolve({ err, headers })) as NextFunction;
    void mw(req as Request, res, next);
  });
}

describe('rateLimit', () => {
  beforeEach(() => {
    zsets.clear();
    failures.enabled = false;
  });

  it('admits requests under the limit', async () => {
    const { rateLimit } = await import('../middleware/rateLimit.js');
    const mw = rateLimit({ bucket: 'test', max_requests: 3 });
    const req = { ip: '1.2.3.4' };

    for (let i = 0; i < 3; i++) {
      expect((await invoke(mw, req)).err).toBeUndefined();
    }
  });

  it('rejects the request that exceeds the limit', async () => {
    const { rateLimit } = await import('../middleware/rateLimit.js');
    const { AppError } = await import('../middleware/errorHandler.js');
    const mw = rateLimit({ bucket: 'test', max_requests: 2 });
    const req = { ip: '1.2.3.4' };

    await invoke(mw, req);
    await invoke(mw, req);
    const third = await invoke(mw, req);

    expect(third.err).toBeInstanceOf(AppError);
    expect((third.err as InstanceType<typeof AppError>).statusCode).toBe(429);
    expect(third.headers['Retry-After']).toBeDefined();
    expect(third.headers['X-RateLimit-Remaining']).toBe('0');
  });

  it('gives each bucket an independent budget', async () => {
    const { rateLimit } = await import('../middleware/rateLimit.js');
    const { AppError } = await import('../middleware/errorHandler.js');
    const broad = rateLimit({ bucket: 'global', max_requests: 100 });
    const strict = rateLimit({ bucket: 'otp', max_requests: 1 });
    const req = { ip: '1.2.3.4' };

    // Traffic through the broad limiter must not consume the strict budget.
    for (let i = 0; i < 5; i++) await invoke(broad, req);

    expect((await invoke(strict, req)).err).toBeUndefined();
    expect((await invoke(strict, req)).err).toBeInstanceOf(AppError);
  });

  it('keys authenticated callers by user, not shared IP', async () => {
    const { rateLimit } = await import('../middleware/rateLimit.js');
    const mw = rateLimit({ bucket: 'test', max_requests: 1 });

    // Two users behind one NAT address must not share a budget.
    const alice = { ip: '10.0.0.1', user: { sub: 'user_alice' } };
    const bob = { ip: '10.0.0.1', user: { sub: 'user_bob' } };

    expect((await invoke(mw, alice)).err).toBeUndefined();
    expect((await invoke(mw, bob)).err).toBeUndefined();
    expect((await invoke(mw, alice)).err).toBeDefined();
  });

  it('admits traffic when the backend is down and fail_open is set', async () => {
    const { rateLimit } = await import('../middleware/rateLimit.js');
    const mw = rateLimit({ bucket: 'test', max_requests: 1, fail_open: true });
    failures.enabled = true;

    expect((await invoke(mw, { ip: '1.2.3.4' })).err).toBeUndefined();
  });

  it('refuses traffic when the backend is down and fail_open is not set', async () => {
    const { rateLimit } = await import('../middleware/rateLimit.js');
    const { AppError } = await import('../middleware/errorHandler.js');
    const mw = rateLimit({ bucket: 'otp', max_requests: 1, fail_open: false });
    failures.enabled = true;

    const outcome = await invoke(mw, { ip: '1.2.3.4' });
    expect(outcome.err).toBeInstanceOf(AppError);
    expect((outcome.err as InstanceType<typeof AppError>).statusCode).toBe(503);
  });

  it('reports the remaining budget', async () => {
    const { rateLimit } = await import('../middleware/rateLimit.js');
    const mw = rateLimit({ bucket: 'test', max_requests: 3 });
    const req = { ip: '1.2.3.4' };

    expect((await invoke(mw, req)).headers['X-RateLimit-Remaining']).toBe('2');
    expect((await invoke(mw, req)).headers['X-RateLimit-Remaining']).toBe('1');
    expect((await invoke(mw, req)).headers['X-RateLimit-Remaining']).toBe('0');
  });
});
