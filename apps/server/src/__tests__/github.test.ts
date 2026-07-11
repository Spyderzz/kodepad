/**
 * GitHub Import Tests
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@octokit/rest', () => ({
  Octokit: vi.fn().mockImplementation(() => ({
    git: {
      getRef: vi.fn().mockRejectedValue(new Error('Not Found')),
      getTree: vi.fn().mockRejectedValue(new Error('Not Found')),
    },
    repos: {
      getContent: vi.fn().mockRejectedValue(new Error('Not Found')),
    },
  })),
}));

const { mockSupabase } = vi.hoisted(() => ({
  mockSupabase: { from: vi.fn() },
}));

vi.mock('../services/supabase.js', () => ({
  supabase: mockSupabase,
}));

vi.mock('../lib/config.js', () => ({
  config: {
    clerk: { secret_key: 'test', publishable_key: 'test', webhook_secret: 'test' },
    supabase: { url: 'https://test.supabase.co', anon_key: 'test', service_role_key: 'test' },
    redis: { url: 'redis://localhost:6379' },
    judge0: { url: 'http://localhost:2358', auth_token: 'test', rate_limit_per_min: 10, timeout: 30000 },
    groq: { api_key: 'test', model: 'test', rate_limit_per_min: 20 },
    resend: { api_key: 're_test' },
    github: { token: 'ghp_test', client_id: '', client_secret: '' },
  },
}));

const redisStore = new Map<string, { value: string; expires: number }>();
vi.mock('../services/redis.js', () => ({
  redis: {
    get: vi.fn((key: string) => {
      const entry = redisStore.get(key);
      if (!entry || Date.now() > entry.expires) return Promise.resolve(null);
      return Promise.resolve(entry.value);
    }),
    set: vi.fn((key: string, value: string) => {
      redisStore.set(key, { value, expires: Date.now() + 300000 });
      return Promise.resolve('OK');
    }),
  },
}));

describe('GitHub Import', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    redisStore.clear();
  });

  it('parses full GitHub URL', async () => {
    const { parseRepoUrl } = await import('../services/github.js');
    const result = parseRepoUrl('https://github.com/facebook/react');
    expect(result).toEqual({ owner: 'facebook', repo: 'react' });
  });

  it('parses shorthand owner/repo', async () => {
    const { parseRepoUrl } = await import('../services/github.js');
    const result = parseRepoUrl('facebook/react');
    expect(result).toEqual({ owner: 'facebook', repo: 'react' });
  });

  it('rejects invalid GitHub URL', async () => {
    const { parseRepoUrl } = await import('../services/github.js');
    const result = parseRepoUrl('not-a-url');
    expect(result).toBeNull();
  });

  it('handles import with API error gracefully', async () => {
    const { importRepo } = await import('../services/github.js');

    mockSupabase.from = vi.fn().mockImplementation(() => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      update: vi.fn().mockReturnThis(),
      upsert: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
      single: vi.fn().mockResolvedValue({ data: null, error: null }),
      then: vi.fn((resolve: (v: unknown) => unknown) => resolve({ data: null, error: null })),
    }));

    const result = await importRepo('room1', 'invalid/repo');
    expect('error' in result).toBe(true);
  });

  it('blocks dangerous file patterns', async () => {
    const { BLOCKED_PATTERNS } = await import('../services/github.js');
    const blocked = ['.env', '.env.local', 'secrets.yml', 'id_rsa', 'node_modules/package/index.js'];
    const allowed = ['src/main.ts', 'README.md', 'package.json', '.gitignore'];

    for (const path of blocked) {
      const matched = BLOCKED_PATTERNS.some((p: RegExp) => p.test(path));
      expect(matched).toBe(true);
    }
    for (const path of allowed) {
      const matched = BLOCKED_PATTERNS.some((p: RegExp) => p.test(path));
      expect(matched).toBe(false);
    }
  });
});
