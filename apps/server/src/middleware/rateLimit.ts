import type { Request, Response, NextFunction } from 'express';
import { AppError } from './errorHandler.js';

// Simple in-memory rate limiter (Redis-backed version will replace this)
const buckets = new Map<string, { tokens: number; last_refill: number }>();

interface RateLimitConfig {
  max_tokens: number;
  refill_interval_ms: number;
  refill_amount: number;
}

const DEFAULT_CONFIG: RateLimitConfig = {
  max_tokens: 60,
  refill_interval_ms: 60_000,
  refill_amount: 60,
};

export function rateLimit(customConfig?: Partial<RateLimitConfig>) {
  const cfg = { ...DEFAULT_CONFIG, ...customConfig };

  return (req: Request, res: Response, next: NextFunction): void => {
    const user = (req as unknown as Record<string, unknown>).user as { sub?: string } | undefined;
    const key = user?.sub ?? req.ip ?? 'anonymous';
    const now = Date.now();

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { tokens: cfg.max_tokens, last_refill: now };
      buckets.set(key, bucket);
    }

    // Refill tokens
    const elapsed = now - bucket.last_refill;
    const refill = Math.floor(elapsed / cfg.refill_interval_ms) * cfg.refill_amount;
    if (refill > 0) {
      bucket.tokens = Math.min(cfg.max_tokens, bucket.tokens + refill);
      bucket.last_refill = now;
    }

    if (bucket.tokens <= 0) {
      res.set('Retry-After', String(Math.ceil(cfg.refill_interval_ms / 1000)));
      throw new AppError(429, 'RATE_LIMITED', 'Too many requests, please slow down');
    }

    bucket.tokens -= 1;
    res.set('X-RateLimit-Remaining', String(bucket.tokens));
    next();
  };
}

// Periodic cleanup of stale buckets (every 5 minutes)
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets.entries()) {
    if (now - bucket.last_refill > 5 * 60 * 1000) {
      buckets.delete(key);
    }
  }
}, 5 * 60 * 1000).unref();
