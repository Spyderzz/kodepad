/**
 * Rate Limiter Tests
 *
 * These cover the middleware as a security control, not just a header setter:
 * that it actually rejects, that separate buckets do not share a budget, and
 * that a Redis outage behaves as configured.
 *
 * The limiter now spends its whole decision inside a Lua script, so the mock below
 * stands in for that script. That means these tests pin the middleware -- the
 * headers, the two failure modes, the keyspace, and that a request costs one round
 * trip -- and the bucket arithmetic as specified, but they cannot catch a typo in
 * the Lua itself; only a real Redis can.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response, NextFunction } from 'express';

const { buckets, failures, calls, cached, clock } = vi.hoisted(() => ({
  buckets: new Map<string, { tokens: number; ts: number }>(),
  failures: { enabled: false },
  /** Round trips, so a test can assert the steady state is one EVALSHA. */
  calls: { evalsha: 0, eval: 0 },
  /** Which script bodies this Redis has been told about, keyed by SHA. */
  cached: new Set<string>(),
  /** The clock the script reads, advanceable so refill can be observed. */
  clock: { now: 1_700_000_000_000 },
}));

vi.mock('../services/redis.js', async () => {
  const { createHash } = await import('node:crypto');
  const sha1 = (s: string) => createHash('sha1').update(s).digest('hex');

  /** The token bucket the script implements, in JS, reading the same ARGV. */
  const runScript = (key: string, args: string[]): [number, number, number] => {
    const capacity = Number(args[0]);
    const refillPerMs = Number(args[1]);
    const now = clock.now;

    const state = buckets.get(key) ?? { tokens: capacity, ts: now };
    let tokens = state.tokens;
    if (now > state.ts) {
      tokens = Math.min(capacity, tokens + (now - state.ts) * refillPerMs);
    }

    let allowed = 0;
    if (tokens >= 1) {
      tokens -= 1;
      allowed = 1;
    }
    buckets.set(key, { tokens, ts: now });

    const retryMs = allowed === 0 ? Math.ceil((1 - tokens) / refillPerMs) : 0;
    return [allowed, Math.floor(tokens), retryMs];
  };

  const guard = () => {
    if (failures.enabled) throw new Error('ECONNREFUSED redis');
  };

  return {
    redis: {
      evalsha: vi.fn(async (sha: string, _numKeys: number, key: string, ...args: string[]) => {
        calls.evalsha++;
        guard();
        // What a Redis that has never been sent this script answers.
        if (!cached.has(sha)) throw new Error('NOSCRIPT No matching script. Please use EVAL.');
        return runScript(key, args);
      }),
      eval: vi.fn(async (script: string, _numKeys: number, key: string, ...args: string[]) => {
        calls.eval++;
        guard();
        cached.add(sha1(script));
        return runScript(key, args);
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
    buckets.clear();
    cached.clear();
    failures.enabled = false;
    calls.evalsha = 0;
    calls.eval = 0;
    clock.now = 1_700_000_000_000;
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
  it('costs one Redis round trip once the script is cached', async () => {
    const { rateLimit } = await import('../middleware/rateLimit.js');
    const mw = rateLimit({ bucket: 'test', max_requests: 5 });
    const req = { ip: '1.2.3.4' };

    // First call teaches Redis the script: EVALSHA misses, EVAL loads it.
    await invoke(mw, req);
    expect(calls.eval).toBe(1);

    calls.evalsha = 0;
    calls.eval = 0;
    await invoke(mw, req);

    // The old limiter spent four commands here, and five when it answered 429.
    expect(calls.evalsha).toBe(1);
    expect(calls.eval).toBe(0);
  });

  it('keys the bucket by namespace and identity', async () => {
    const { rateLimit } = await import('../middleware/rateLimit.js');
    await invoke(rateLimit({ bucket: 'otp', max_requests: 1 }), { ip: '1.2.3.4' });

    expect([...buckets.keys()]).toEqual(['ratelimit:otp:1.2.3.4']);
  });

  it('refills continuously rather than at a window boundary', async () => {
    const { rateLimit } = await import('../middleware/rateLimit.js');
    const mw = rateLimit({ bucket: 'test', max_requests: 2, window_ms: 1_000 });
    const req = { ip: '1.2.3.4' };

    await invoke(mw, req);
    await invoke(mw, req);
    expect((await invoke(mw, req)).err).toBeDefined();

    // Two thirds of a token in: still refused, and no window has elapsed.
    clock.now += 400;
    expect((await invoke(mw, req)).err).toBeDefined();

    clock.now += 200;
    expect((await invoke(mw, req)).err).toBeUndefined();
  });

  it('asks the caller to wait only for the next token', async () => {
    const { rateLimit } = await import('../middleware/rateLimit.js');
    const mw = rateLimit({ bucket: 'test', max_requests: 60, window_ms: 60_000 });
    const req = { ip: '1.2.3.4' };

    for (let i = 0; i < 60; i++) await invoke(mw, req);
    const refused = await invoke(mw, req);

    // The sliding window sent this caller away for as long as it took the oldest
    // of the sixty requests to age out; one token accrues in a second.
    expect(refused.headers['Retry-After']).toBe('1');
  });

  it('never hands back a Retry-After of zero', async () => {
    const { rateLimit } = await import('../middleware/rateLimit.js');
    const mw = rateLimit({ bucket: 'test', max_requests: 5_000, window_ms: 1_000 });
    const req = { ip: '1.2.3.4' };

    for (let i = 0; i < 5_000; i++) await invoke(mw, req);
    const refused = await invoke(mw, req);

    // A token accrues here in a fifth of a millisecond, which rounds to no wait
    // at all -- an invitation to retry into another refusal.
    expect(refused.err).toBeDefined();
    expect(Number(refused.headers['Retry-After'])).toBeGreaterThanOrEqual(1);
  });

  it('does not let an idle bucket accumulate past its capacity', async () => {
    const { rateLimit } = await import('../middleware/rateLimit.js');
    const mw = rateLimit({ bucket: 'test', max_requests: 3, window_ms: 1_000 });
    const req = { ip: '1.2.3.4' };

    await invoke(mw, req);
    clock.now += 60_000;

    // Sixty windows of credit would buy a burst far past the limit.
    expect((await invoke(mw, req)).headers['X-RateLimit-Remaining']).toBe('2');
  });
});
