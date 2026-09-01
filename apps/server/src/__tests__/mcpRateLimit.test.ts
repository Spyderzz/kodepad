/**
 * MCP Per-User Tool Rate Limiter Tests
 *
 * Tests the Redis-based INCR + EXPIRE rate limiter for MCP tool calls:
 * - Counts calls and allows within limit
 * - Rejects when limit exceeded
 * - Resets after window expires
 * - Fails open on Redis errors
 * - Disabled when MCP_ENABLED=false
 * - Disabled when user_tool_rate_limit <= 0
 */

process.env.GEMINI_API_KEY = 'test-gemini-key';
process.env.SUPABASE_URL = 'https://test.supabase.co';
process.env.SUPABASE_ANON_KEY = 'test-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key';
process.env.CLERK_SECRET_KEY = 'test-clerk-key';
process.env.CLERK_PUBLISHABLE_KEY = 'test-clerk-pub-key';
process.env.CLERK_WEBHOOK_SECRET = 'test-clerk-webhook';
process.env.RESEND_API_KEY = 'test-resend-key';
process.env.GROQ_API_KEY = 'test-groq-key';

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ─── Mocks ──────────────────────────────────────────────────────

const { mockRedis, mockConfig } = vi.hoisted(() => ({
  mockRedis: {
    incr: vi.fn().mockResolvedValue(1),
    expire: vi.fn().mockResolvedValue(1),
  },
  mockConfig: {
    mcp: {
      enabled: true,
      user_tool_rate_limit: 50,
    },
  },
}));

vi.mock('../services/redis.js', () => ({ redis: mockRedis }));
vi.mock('../lib/config.js', () => ({ config: mockConfig }));

async function getRateLimiter() {
  return import('../services/mcp/rateLimit.js');
}

// ─── Tests ──────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
  mockRedis.incr.mockResolvedValue(1);
  mockRedis.expire.mockResolvedValue(1);
  mockConfig.mcp.enabled = true;
  mockConfig.mcp.user_tool_rate_limit = 50;
});

describe('mcpRateLimit — within limit', () => {
  it('allows when count is below limit', async () => {
    mockRedis.incr.mockResolvedValue(1);
    const { checkMcpToolRateLimit } = await getRateLimiter();

    const result = await checkMcpToolRateLimit('user-1');

    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(49);
    expect(mockRedis.incr).toHaveBeenCalledWith('mcp:rate:user-1');
  });

  it('allows when count equals limit', async () => {
    mockRedis.incr.mockResolvedValue(50);
    const { checkMcpToolRateLimit } = await getRateLimiter();

    const result = await checkMcpToolRateLimit('user-1');

    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(0);
  });
});

describe('mcpRateLimit — exceeded', () => {
  it('rejects when count exceeds limit', async () => {
    mockRedis.incr.mockResolvedValue(51);
    const { checkMcpToolRateLimit } = await getRateLimiter();

    const result = await checkMcpToolRateLimit('user-1');

    expect(result.allowed).toBe(false);
    expect(result.remaining).toBe(0);
  });
});

describe('mcpRateLimit — TTL', () => {
  it('sets expiry on first call in window', async () => {
    mockRedis.incr.mockResolvedValue(1);
    const { checkMcpToolRateLimit } = await getRateLimiter();

    await checkMcpToolRateLimit('user-1');

    expect(mockRedis.expire).toHaveBeenCalledWith('mcp:rate:user-1', 60);
  });

  it('does not set expiry on subsequent calls in window', async () => {
    mockRedis.incr.mockResolvedValue(5);
    const { checkMcpToolRateLimit } = await getRateLimiter();

    await checkMcpToolRateLimit('user-1');

    expect(mockRedis.expire).not.toHaveBeenCalled();
  });
});

describe('mcpRateLimit — per-user isolation', () => {
  it('uses separate keys per user', async () => {
    const { checkMcpToolRateLimit } = await getRateLimiter();

    await checkMcpToolRateLimit('user-1');
    await checkMcpToolRateLimit('user-2');

    expect(mockRedis.incr).toHaveBeenCalledWith('mcp:rate:user-1');
    expect(mockRedis.incr).toHaveBeenCalledWith('mcp:rate:user-2');
  });
});

describe('mcpRateLimit — Redis failure', () => {
  it('fails open on Redis error', async () => {
    mockRedis.incr.mockRejectedValue(new Error('ECONNREFUSED'));
    const { checkMcpToolRateLimit } = await getRateLimiter();

    const result = await checkMcpToolRateLimit('user-1');

    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(50);
  });
});

describe('mcpRateLimit — disabled', () => {
  it('skips rate limiting when MCP_ENABLED=false', async () => {
    mockConfig.mcp.enabled = false;
    const { checkMcpToolRateLimit } = await getRateLimiter();

    const result = await checkMcpToolRateLimit('user-1');

    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(Infinity);
    expect(mockRedis.incr).not.toHaveBeenCalled();
  });

  it('skips rate limiting when user_tool_rate_limit <= 0', async () => {
    mockConfig.mcp.user_tool_rate_limit = 0;
    const { checkMcpToolRateLimit } = await getRateLimiter();

    const result = await checkMcpToolRateLimit('user-1');

    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(Infinity);
    expect(mockRedis.incr).not.toHaveBeenCalled();
  });
});
