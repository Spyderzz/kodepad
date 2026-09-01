/**
 * Per-user MCP tool call rate limiter.
 *
 * Simple Redis INCR + EXPIRE counter: one key per user per minute window.
 * When the limit is exceeded, the orchestrator returns a tool-level error
 * message to the model (not an HTTP 429) so the model can adapt.
 *
 * Disabled entirely when MCP_ENABLED=false.
 */

import { redis } from '../redis.js';
import { config } from '../../lib/config.js';
import { logger } from '../../lib/logger.js';

const WINDOW_SECONDS = 60;

export interface McpRateLimitResult {
  allowed: boolean;
  remaining: number;
}

/**
 * Check and consume one tool call for the given user.
 *
 * Returns `{ allowed: false }` when the user has hit the per-minute ceiling.
 * On Redis failure, fails open (allows the call) to avoid stalling user requests.
 */
export async function checkMcpToolRateLimit(userId: string): Promise<McpRateLimitResult> {
  if (!config.mcp.enabled) {
    return { allowed: true, remaining: Infinity };
  }

  const limit = config.mcp.user_tool_rate_limit;
  if (limit <= 0) {
    return { allowed: true, remaining: Infinity };
  }

  const key = `mcp:rate:${userId}`;

  try {
    const count = await redis.incr(key);
    // Set expiry only on the first call in a window to avoid resetting the TTL
    // on every request. EXPIRE is a no-op that refreshes if the key already has
    // a TTL, but the conditional avoids a round trip in the hot path.
    if (count === 1) {
      await redis.expire(key, WINDOW_SECONDS);
    }

    const remaining = Math.max(0, limit - count);
    return { allowed: count <= limit, remaining };
  } catch (err) {
    logger.warn('MCP rate limiter backend error — failing open', {
      userId,
      error: (err as Error).message,
    });
    return { allowed: true, remaining: limit };
  }
}
