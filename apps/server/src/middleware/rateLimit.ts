import { createHash } from 'node:crypto';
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
   * What to do when Redis is unreachable. `true` admits the request -- right for
   * broad traffic limits, where an outage should not take the whole API down.
   * `false` rejects with 503 -- right for OTP and other abuse-sensitive routes,
   * where serving unlimited attempts is worse than a brief outage.
   */
  fail_open?: boolean;
}

const DEFAULT_MAX_REQUESTS = 60;
const DEFAULT_WINDOW_MS = 60_000;

/**
 * Token bucket, decided entirely inside Redis.
 *
 * Two numbers per identity -- tokens left and when they were last topped up --
 * held in a hash that costs the same whether the caller made one request or a
 * thousand. The previous implementation kept a sorted set with one member per
 * request, so a caller at the limit of a 60/minute bucket occupied sixty members
 * plus their scores, and every request paid a four-command MULTI to prune, record
 * and recount them (a fifth ZRANGE when it had to answer 429). Routes that stack
 * a global limiter under a per-route one paid all of that twice.
 *
 * The bucket refills continuously rather than resetting on a window boundary, so
 * a caller who has just been refused gets a usable Retry-After -- the time for
 * one whole token to accrue -- instead of waiting out a whole window.
 *
 * `TIME` is read inside the script rather than passed in: every API process would
 * otherwise stamp the bucket with its own clock, and one host running fast would
 * park `ts` in the future and stall refills for everybody else. That makes the
 * script non-deterministic, which Redis replicates by effect.
 */
const TOKEN_BUCKET = `
local key = KEYS[1]
local capacity = tonumber(ARGV[1])
local refill_per_ms = tonumber(ARGV[2])
local ttl_ms = tonumber(ARGV[3])

local time = redis.call('TIME')
local now = (tonumber(time[1]) * 1000) + math.floor(tonumber(time[2]) / 1000)

local state = redis.call('HMGET', key, 'tokens', 'ts')
local tokens = tonumber(state[1])
local ts = tonumber(state[2])

if tokens == nil or ts == nil then
  tokens = capacity
  ts = now
end

if now > ts then
  tokens = math.min(capacity, tokens + ((now - ts) * refill_per_ms))
end

local allowed = 0
if tokens >= 1 then
  tokens = tokens - 1
  allowed = 1
end

redis.call('HSET', key, 'tokens', tokens, 'ts', now)
redis.call('PEXPIRE', key, ttl_ms)

local retry_ms = 0
if allowed == 0 then
  retry_ms = math.ceil((1 - tokens) / refill_per_ms)
end

return { allowed, math.floor(tokens), retry_ms }
`;

/** Computed once so the steady state is a single EVALSHA per request. */
const TOKEN_BUCKET_SHA = createHash('sha1').update(TOKEN_BUCKET).digest('hex');

/** What the script reports: may the request proceed, budget left, how long to wait. */
interface BucketVerdict {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}
/**
 * Ask Redis for a verdict in one round trip.
 *
 * EVALSHA is tried first and the script body is only sent when Redis says it has
 * never seen it -- once per server, not once per request. Anything else is a
 * backend failure and belongs to the caller's `fail_open` decision.
 */
async function consumeToken(
  redisKey: string,
  capacity: number,
  windowMs: number,
): Promise<BucketVerdict> {
  const refillPerMs = capacity / windowMs;
  // A bucket refills to full in one window, so a key idle for longer than that
  // holds nothing a fresh key would not: let it expire and save the memory.
  const args = [String(capacity), String(refillPerMs), String(windowMs + 1_000)];

  let reply: unknown;
  try {
    reply = await redis.evalsha(TOKEN_BUCKET_SHA, 1, redisKey, ...args);
  } catch (err) {
    if (!/NOSCRIPT/i.test((err as Error).message)) throw err;
    reply = await redis.eval(TOKEN_BUCKET, 1, redisKey, ...args);
  }

  if (!Array.isArray(reply) || reply.length < 3) {
    throw new Error(`Unexpected rate limit reply: ${JSON.stringify(reply)}`);
  }

  const [allowed, remaining, retryAfterMs] = reply.map(Number);
  if (![allowed, remaining, retryAfterMs].every(Number.isFinite)) {
    throw new Error(`Unexpected rate limit reply: ${JSON.stringify(reply)}`);
  }

  return { allowed: allowed === 1, remaining, retryAfterMs };
}

/**
 * Redis-backed token-bucket rate limiter.
 *
 * The whole decision -- refill, spend, and the retry hint -- happens inside one
 * script, so it is atomic for free: read and increment as separate round trips and
 * two concurrent requests both see the pre-increment count and both slip past the
 * limit.
 */
export function rateLimit(options: RateLimitOptions) {
  const { bucket } = options;
  const maxRequests = options.max_requests ?? DEFAULT_MAX_REQUESTS;
  const windowMs = options.window_ms ?? DEFAULT_WINDOW_MS;
  const failOpen = options.fail_open ?? true;

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const user = (req as unknown as Record<string, unknown>).user as { sub?: string } | undefined;
    const identity = user?.sub ?? req.ip ?? 'anonymous';
    const redisKey = `ratelimit:${bucket}:${identity}`;

    let verdict: BucketVerdict;
    try {
      verdict = await consumeToken(redisKey, maxRequests, windowMs);
    } catch (err) {
      // Backend failure only -- never a limit decision. Raising the 429 inside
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

    if (!verdict.allowed) {
      res.set('X-RateLimit-Remaining', '0');
      // Never zero: a Retry-After of 0 invites an immediate retry that is certain
      // to be refused as well.
      res.set('Retry-After', String(Math.max(1, Math.ceil(verdict.retryAfterMs / 1000))));
      next(new AppError(429, 'RATE_LIMITED', 'Too many requests, please slow down'));
      return;
    }

    res.set('X-RateLimit-Remaining', String(verdict.remaining));
    next();
  };
}
