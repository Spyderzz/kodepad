import type { Request, Response, NextFunction } from 'express';
import { AppError } from './errorHandler.js';
import { redis } from '../services/redis.js';
import { logger } from '../lib/logger.js';

interface RateLimitConfig {
  max_requests: number;
  window_ms: number;
}

const DEFAULT_CONFIG: RateLimitConfig = {
  max_requests: 60,
  window_ms: 60_000,
};

/**
 * Redis-backed sliding window rate limiter.
 * Uses a sorted set with timestamps as scores for accurate sliding window.
 * Key format: ratelimit:{identifier}:{window_start}
 */
export function rateLimit(customConfig?: Partial<RateLimitConfig>) {
  const cfg = { ...DEFAULT_CONFIG, ...customConfig };

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const user = (req as unknown as Record<string, unknown>).user as { sub?: string } | undefined;
    const key = user?.sub ?? req.ip ?? 'anonymous';
    const redisKey = `ratelimit:${key}`;
    const now = Date.now();
    const windowStart = now - cfg.window_ms;

    try {
      // Remove expired entries
      await redis.zremrangebyscore(redisKey, 0, windowStart);

      // Count current requests in window
      const count = await redis.zcard(redisKey);

      if (count >= cfg.max_requests) {
        // Get oldest entry to calculate retry-after
        const oldest = await redis.zrange(redisKey, 0, 0, 'WITHSCORES');
        const retryAfter = oldest.length >= 2
          ? Math.ceil((parseInt(oldest[1]) + cfg.window_ms - now) / 1000)
          : Math.ceil(cfg.window_ms / 1000);

        res.set('Retry-After', String(Math.max(1, retryAfter)));
        res.set('X-RateLimit-Limit', String(cfg.max_requests));
        res.set('X-RateLimit-Remaining', '0');
        throw new AppError(429, 'RATE_LIMITED', 'Too many requests, please slow down');
      }

      // Add current request
      const member = `${now}:${Math.random().toString(36).slice(2)}`;
      await redis.zadd(redisKey, now, member);
      await redis.expire(redisKey, Math.ceil(cfg.window_ms / 1000) + 1);

      res.set('X-RateLimit-Limit', String(cfg.max_requests));
      res.set('X-RateLimit-Remaining', String(cfg.max_requests - count - 1));
      next();
    } catch (err) {
      // On Redis error, fail open (log but don't block)
      logger.warn('Rate limiter Redis error, failing open', { error: (err as Error).message });
      next();
    }
  };
}
