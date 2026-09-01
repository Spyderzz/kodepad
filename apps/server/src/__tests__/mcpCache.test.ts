/**
 * MCP Tool Cache Tests
 *
 * Tests for the two-tier Redis tool result cache introduced in Plan 5.2.
 * These tests verify:
 * - Per-class TTLs (docs cached longer than repo)
 * - Cache keys include repo identity for scoping
 * - Only allowlisted tools are cacheable
 * - Cache misses return null
 * - Cache hits return stored values
 * - Errors are swallowed (cache failures don't block tool calls)
 * - Repo identity resolution from rooms table
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock variables MUST use vi.hoisted() so they are available when vi.mock
// factories run (vi.mock is hoisted to the top of the file by vitest).
const { mockRedis, mockSupabase } = vi.hoisted(() => ({
  mockRedis: {
    get: vi.fn(),
    setex: vi.fn(),
    keys: vi.fn(),
    del: vi.fn(),
  },
  mockSupabase: {
    from: vi.fn(),
  },
}));

vi.mock('../services/redis.js', () => ({ redis: mockRedis }));
vi.mock('../services/supabase.js', () => ({ supabase: mockSupabase }));
vi.mock('../lib/logger.js', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));
vi.mock('../lib/config.js', () => ({
  config: {
    mcp: {
      enabled: true,
      connect_timeout_ms: 8000,
    },
    supabase: { url: 'https://test.supabase.co', service_role_key: 'test-key' },
  },
}));

import {
  getCacheTier,
  maybeGetCachedResult,
  maybeCacheResult,
  resolveRepoIdentity,
  invalidateRepoCache,
} from '../services/mcp/cache.js';

describe('getCacheTier', () => {
  it('returns docs for documentation tools', () => {
    expect(getCacheTier('search_documentation')).toBe('docs');
    expect(getCacheTier('resolve_library_id')).toBe('docs');
    expect(getCacheTier('get_library_docs')).toBe('docs');
  });

  it('returns repo for GitHub tools', () => {
    expect(getCacheTier('get_file_contents')).toBe('repo');
    expect(getCacheTier('list_commits')).toBe('repo');
    expect(getCacheTier('search_code')).toBe('repo');
  });

  it('returns undefined for non-cacheable tools', () => {
    expect(getCacheTier('get_room_file_tree')).toBeUndefined();
    expect(getCacheTier('read_room_file')).toBeUndefined();
    expect(getCacheTier('get_last_execution_output')).toBeUndefined();
    expect(getCacheTier('unknown_tool')).toBeUndefined();
  });
});

describe('maybeGetCachedResult', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns null for non-cacheable tools', async () => {
    const result = await maybeGetCachedResult('get_room_file_tree', {});
    expect(result).toBeNull();
    expect(mockRedis.get).not.toHaveBeenCalled();
  });

  it('returns cached value on hit', async () => {
    mockRedis.get.mockResolvedValue('cached documentation text');

    const result = await maybeGetCachedResult(
      'search_documentation',
      { query: 'react hooks' },
      'room-123',
    );

    expect(result).toBe('cached documentation text');
    expect(mockRedis.get).toHaveBeenCalledTimes(1);
    const cacheKey = mockRedis.get.mock.calls[0][0];
    expect(cacheKey).toMatch(/^mcp:tool:docs:/);
    expect(cacheKey).toContain('search_documentation');
  });

  it('returns null on cache miss', async () => {
    mockRedis.get.mockResolvedValue(null);

    const result = await maybeGetCachedResult(
      'search_documentation',
      { query: 'react hooks' },
    );

    expect(result).toBeNull();
  });

  it('returns null on Redis error', async () => {
    mockRedis.get.mockRejectedValue(new Error('Redis connection lost'));

    const result = await maybeGetCachedResult(
      'search_documentation',
      { query: 'react hooks' },
    );

    expect(result).toBeNull();
  });

  it('includes repo identity in cache key for repo-tier tools', async () => {
    mockSupabase.from.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: {
          github_repo_url: 'https://github.com/owner/repo',
          github_repo_branch: 'main',
        },
        error: null,
      }),
    });
    mockRedis.get.mockResolvedValue(null);

    await maybeGetCachedResult(
      'get_file_contents',
      { path: 'src/index.ts' },
      'room-456',
    );

    const cacheKey = mockRedis.get.mock.calls[0][0];
    expect(cacheKey).toContain('owner/repo@main');
  });

  it('sorts argument keys for stable cache keys', async () => {
    mockRedis.get.mockResolvedValue(null);

    await maybeGetCachedResult('search_documentation', { b: 2, a: 1 });
    await maybeGetCachedResult('search_documentation', { a: 1, b: 2 });

    const key1 = mockRedis.get.mock.calls[0][0];
    const key2 = mockRedis.get.mock.calls[1][0];
    expect(key1).toBe(key2);
  });
});

describe('maybeCacheResult', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns false for non-cacheable tools', async () => {
    const result = await maybeCacheResult('get_room_file_tree', {}, 'tree text');
    expect(result).toBe(false);
    expect(mockRedis.setex).not.toHaveBeenCalled();
  });

  it('caches successful results', async () => {
    const result = await maybeCacheResult(
      'search_documentation',
      { query: 'react' },
      'documentation about react',
    );

    expect(result).toBe(true);
    expect(mockRedis.setex).toHaveBeenCalledTimes(1);
    const [key, ttl, value] = mockRedis.setex.mock.calls[0];
    expect(key).toMatch(/^mcp:tool:docs:/);
    expect(ttl).toBe(30 * 60); // 30 minutes for docs
    expect(value).toBe('documentation about react');
  });

  it('does not cache empty results', async () => {
    const result = await maybeCacheResult(
      'search_documentation',
      { query: 'nonexistent' },
      '',
    );

    expect(result).toBe(true); // Still returns true (tool is cacheable)
    expect(mockRedis.setex).not.toHaveBeenCalled();
  });

  it('uses shorter TTL for repo-tier tools', async () => {
    mockSupabase.from.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: {
          github_repo_url: 'https://github.com/owner/repo',
          github_repo_branch: 'develop',
        },
        error: null,
      }),
    });

    await maybeCacheResult(
      'get_file_contents',
      { path: 'README.md' },
      'file content here',
      'room-789',
    );

    const [, ttl] = mockRedis.setex.mock.calls[0];
    expect(ttl).toBe(5 * 60); // 5 minutes for repo
  });

  it('handles Redis write errors gracefully', async () => {
    mockRedis.setex.mockRejectedValue(new Error('Redis read-only'));

    // Should not throw.
    const result = await maybeCacheResult(
      'search_documentation',
      { query: 'react' },
      'docs text',
    );

    expect(result).toBe(true);
  });
});

describe('resolveRepoIdentity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns owner/repo@branch for rooms with GitHub imports', async () => {
    mockSupabase.from.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: {
          github_repo_url: 'https://github.com/facebook/react',
          github_repo_branch: 'main',
        },
        error: null,
      }),
    });

    const identity = await resolveRepoIdentity('room-123');
    expect(identity).toBe('facebook/react@main');
  });

  it('handles SSH-style URLs', async () => {
    mockSupabase.from.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: {
          github_repo_url: 'git@github.com:owner/repo.git',
          github_repo_branch: 'feature',
        },
        error: null,
      }),
    });

    const identity = await resolveRepoIdentity('room-456');
    expect(identity).toBe('owner/repo@feature');
  });

  it('returns undefined for rooms without GitHub imports', async () => {
    mockSupabase.from.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: { github_repo_url: null, github_repo_branch: null },
        error: null,
      }),
    });

    const identity = await resolveRepoIdentity('room-789');
    expect(identity).toBeUndefined();
  });

  it('returns undefined on database errors', async () => {
    mockSupabase.from.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: null,
        error: { message: 'connection refused' },
      }),
    });

    const identity = await resolveRepoIdentity('room-000');
    expect(identity).toBeUndefined();
  });

  it('defaults to main branch when branch is null', async () => {
    mockSupabase.from.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: {
          github_repo_url: 'https://github.com/owner/repo',
          github_repo_branch: null,
        },
        error: null,
      }),
    });

    const identity = await resolveRepoIdentity('room-abc');
    expect(identity).toBe('owner/repo@main');
  });
});

describe('invalidateRepoCache', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('deletes all keys matching the repo pattern', async () => {
    mockRedis.keys.mockResolvedValue([
      'mcp:tool:repo:owner/repo@main:key1',
      'mcp:tool:repo:owner/repo@main:key2',
    ]);
    mockRedis.del.mockResolvedValue(2);

    await invalidateRepoCache('owner/repo@main');

    expect(mockRedis.keys).toHaveBeenCalledWith('mcp:tool:repo:owner/repo@main:*');
    expect(mockRedis.del).toHaveBeenCalledWith(
      'mcp:tool:repo:owner/repo@main:key1',
      'mcp:tool:repo:owner/repo@main:key2',
    );
  });

  it('does nothing when no keys match', async () => {
    mockRedis.keys.mockResolvedValue([]);

    await invalidateRepoCache('owner/other@main');

    expect(mockRedis.del).not.toHaveBeenCalled();
  });

  it('handles Redis errors gracefully', async () => {
    mockRedis.keys.mockRejectedValue(new Error('Redis down'));

    // Should not throw.
    await expect(invalidateRepoCache('owner/repo@main')).resolves.toBeUndefined();
  });
});
