import { randomUUID } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { AppError } from './errorHandler.js';
import { redis } from '../services/redis.js';
import { logger } from '../lib/logger.js';

export interface RateLimitOptions {
  /**
   * Namespace for the counter. Limiters with different buckets never share a
   * budget, so a burst of cheap reads cannot exhaust an expensive route's quota.
   */
  bucket: string;
  max_requests?: number;
  window_ms?: number;
  /**
   * What to do when Redis is unreachable. `true` admits the request — right for
   * broad traffic limits, where an outage should not take the whole API down.
   * `false` rejects with 503 — right for OTP and other abuse-sensitive routes,
   * where serving unlimited attempts is worse than a brief outage.
   */
  fail_open?: boolean;
}

const DEFAULT_MAX_REQUESTS = 60;
const DEFAULT_WINDOW_MS = 60_000;

/**
 * Redis-backed sliding-window rate limiter.
 *
 * Counts requests in a sorted set scored by timestamp. The prune/record/count
 * sequence runs in a single MULTI: issued as separate round trips, two
 * concurrent requests each read the pre-increment count and both slip past the
 * limit — the window is only as accurate as the increment is atomic.
 */
export function rateLimit(options: RateLimitOptions) {
  const { bucket } = options;
  const maxRequests = options.max_requests ?? DEFAULT_MAX_REQUESTS;
  const windowMs = options.window_ms ?? DEFAULT_WINDOW_MS;
  const failOpen = options.fail_open ?? true;
  const ttlSeconds = Math.ceil(windowMs / 1000) + 1;

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const user = (req as unknown as Record<string, unknown>).user as { sub?: string } | undefined;
    const identity = user?.sub ?? req.ip ?? 'anonymous';
    const redisKey = `ratelimit:${bucket}:${identity}`;
    const now = Date.now();

    let count: number;
    try {
      const results = await redis
        .multi()
        .zremrangebyscore(redisKey, 0, now - windowMs)
        .zadd(redisKey, now, `${now}:${randomUUID()}`)
        .zcard(redisKey)
        .expire(redisKey, ttlSeconds)
        .exec();

      if (!results) throw new Error('Rate limit transaction returned no result');

      const [zcardErr, zcardValue] = results[2] ?? [new Error('missing ZCARD reply'), null];
      if (zcardErr) throw zcardErr;

      count = Number(zcardValue);
      if (!Number.isFinite(count)) throw new Error(`Unexpected ZCARD reply: ${String(zcardValue)}`);
    } catch (err) {
      // Backend failure only — never a limit decision. Raising the 429 inside
      // this try would let this handler swallow it and admit the request.
      logger.warn('Rate limiter backend error', {
        bucket,
        fail_open: failOpen,
        error: (err as Error).message,
      });

      if (failOpen) {
        next();
        return;
      }

      next(new AppError(503, 'RATE_LIMIT_UNAVAILABLE', 'Service temporarily unavailable, please retry'));
      return;
    }

    res.set('X-RateLimit-Limit', String(maxRequests));

    // The count includes the request just recorded, so the limit is breached at
    // strictly greater than max.
    if (count > maxRequests) {
      res.set('X-RateLimit-Remaining', '0');
      res.set('Retry-After', String(await retryAfterSeconds(redisKey, windowMs, now)));
      next(new AppError(429, 'RATE_LIMITED', 'Too many requests, please slow down'));
      return;
    }

    res.set('X-RateLimit-Remaining', String(maxRequests - count));
    next();
  };
}

/**
 * Seconds until the oldest request in the window expires. Falls back to the full
 * window when the set cannot be read — a slightly long wait beats no hint.
 */
async function retryAfterSeconds(redisKey: string, windowMs: number, now: number): Promise<number> {
  const fallback = Math.ceil(windowMs / 1000);

  try {
    const oldest = await redis.zrange(redisKey, 0, 0, 'WITHSCORES');
    if (oldest.length < 2) return fallback;

    const oldestScore = parseInt(oldest[1], 10);
    if (!Number.isFinite(oldestScore)) return fallback;

    return Math.max(1, Math.ceil((oldestScore + windowMs - now) / 1000));
  } catch {
    return fallback;
  }
}
