/**
 * AI Rate Limit Middleware
 *
 * Wraps the base token-bucket rate limiter with a check for active BYO keys.
 * If the user has supplied their own active API key (OpenAI / Anthropic / Gemini),
 * their requests bypass the server-side pooled rate limits.
 */
import type { Request, Response, NextFunction } from 'express';
import { rateLimit, type RateLimitOptions } from './rateLimit.js';
import { supabase } from '../services/supabase.js';
import { hasActiveByoKey } from '../services/aiRouter.js';

export function aiRateLimit(options: RateLimitOptions) {
  const baseLimiter = rateLimit(options);

  return async (req: Request, res: Response, next: NextFunction) => {
    const clerkId = ((req as unknown as Record<string, unknown>).user as { sub?: string })?.sub;

    if (clerkId) {
      try {
        const { data: user } = await supabase
          .from('users')
          .select('id')
          .eq('clerk_id', clerkId)
          .maybeSingle();

        if (user?.id) {
          const hasByo = await hasActiveByoKey(user.id);
          if (hasByo) {
            // Bypass server pooled rate limits since user is on their own quota
            return next();
          }
        }
      } catch {
        // If DB or cache check fails, fall through to base limiter safely
      }
    }

    return baseLimiter(req, res, next);
  };
}
