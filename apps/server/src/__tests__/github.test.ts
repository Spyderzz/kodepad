/**
 * GitHub Import Tests
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockOctokit } = vi.hoisted(() => ({
  mockOctokit: {
    git: { getRef: vi.fn(), getTree: vi.fn() },
    repos: { get: vi.fn(), getContent: vi.fn() },
  },
}));

vi.mock('@octokit/rest', () => ({
  Octokit: vi.fn().mockImplementation(() => mockOctokit),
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

const PRIVATE_ERROR = 'Only public repositories can be imported.';

describe('GitHub Import', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    redisStore.clear();

    // Default: repo is public, every content call fails. Tests that care about
    // content override the specific call they exercise.
    mockOctokit.repos.get.mockResolvedValue({ data: { private: false } });
    mockOctokit.git.getRef.mockRejectedValue(new Error('Not Found'));
    mockOctokit.git.getTree.mockRejectedValue(new Error('Not Found'));
    mockOctokit.repos.getContent.mockRejectedValue(new Error('Not Found'));
  });

  // ─── URL parsing ─────────────────────────────────────────────

  it('parses full GitHub URL', async () => {
    const { parseRepoUrl } = await import('../services/github.js');
    expect(parseRepoUrl('https://github.com/facebook/react')).toEqual({ owner: 'facebook', repo: 'react' });
  });

  it('parses shorthand owner/repo', async () => {
    const { parseRepoUrl } = await import('../services/github.js');
    expect(parseRepoUrl('facebook/react')).toEqual({ owner: 'facebook', repo: 'react' });
  });

  it('rejects invalid GitHub URL', async () => {
    const { parseRepoUrl } = await import('../services/github.js');
    expect(parseRepoUrl('not-a-url')).toBeNull();
  });

  it('strips a trailing .git suffix only at the end', async () => {
    const { parseRepoUrl } = await import('../services/github.js');
    expect(parseRepoUrl('https://github.com/facebook/react.git')).toEqual({ owner: 'facebook', repo: 'react' });
    // An unanchored replace would mangle this into `awesomeops`.
    expect(parseRepoUrl('https://github.com/awesome/awesome.gitops'))
      .toEqual({ owner: 'awesome', repo: 'awesome.gitops' });
  });

  it('rejects traversal segments as owner or repo names', async () => {
    const { parseRepoUrl } = await import('../services/github.js');
    expect(parseRepoUrl('https://github.com/../etc')).toBeNull();
    expect(parseRepoUrl('../etc')).toBeNull();
    expect(parseRepoUrl('https://github.com/owner/..')).toBeNull();
  });

  // ─── Blocklist ───────────────────────────────────────────────

  describe('isBlocked', () => {
    const blocked: [string, string][] = [
      ['root .env', '.env'],
      ['root .env variant', '.env.local'],
      ['root secrets', 'secrets.yml'],
      ['root ssh key', 'id_rsa'],
      ['vendored deps', 'node_modules/package/index.js'],

      // Nested paths — a `^`-anchored pattern misses all of these, which is
      // where projects actually keep secrets.
      ['nested .env', 'apps/server/.env'],
      ['nested .env variant', 'config/.env.local'],
      ['nested direnv', 'infra/.envrc'],
      ['nested ssh key', 'backend/id_rsa'],
      ['nested ssh pubkey', 'deploy/keys/id_ed25519.pub'],
      ['nested secrets', 'deploy/secrets.yml'],
      ['nested credentials', 'infra/credentials.json'],
      ['nested npmrc', 'packages/api/.npmrc'],
      ['nested cert', 'certs/server.pem'],
      ['nested keystore', 'android/app/release.keystore'],

      // Alternate spellings of the same file.
      ['duplicate slashes', 'apps//server/.env'],
      ['leading dot-slash', './.env'],
      ['inner dot segment', 'apps/./server/.env'],
      ['backslash separators', 'apps\\server\\.env'],
      ['uppercase', 'apps/server/.ENV'],
    ];

    const allowed: [string, string][] = [
      ['source file', 'src/main.ts'],
      ['readme', 'README.md'],
      ['manifest', 'package.json'],
      ['gitignore', '.gitignore'],
      ['env-prefixed source', 'src/environment.ts'],
      ['key-suffixed source', 'src/keyboard.ts'],
      ['keystore doc', 'docs/keystore-setup.md'],
      // The old unanchored /dist\// over-blocked this.
      ['dist-suffixed dir', 'mydist/index.js'],
    ];

    it.each(blocked)('blocks %s (%s)', async (_label, path) => {
      const { isBlocked } = await import('../services/github.js');
      expect(isBlocked(path)).toBe(true);
    });

    it.each(allowed)('allows %s (%s)', async (_label, path) => {
      const { isBlocked } = await import('../services/github.js');
      expect(isBlocked(path)).toBe(false);
    });
  });

  it('blocks a nested secret before spending any GitHub API call', async () => {
    const { getFileContent } = await import('../services/github.js');

    const result = await getFileContent('facebook/react', 'apps/server/.env');

    expect(result).toEqual({ error: 'File is blocked from import' });
    expect(mockOctokit.repos.get).not.toHaveBeenCalled();
    expect(mockOctokit.repos.getContent).not.toHaveBeenCalled();
  });

  // ─── Public-repo enforcement ─────────────────────────────────
  // The Octokit client carries the server's token. These assert the token's
  // read scope cannot be borrowed by naming a private repo.

  it('refuses to list the tree of a private repo', async () => {
    mockOctokit.repos.get.mockResolvedValue({ data: { private: true } });
    const { getRepoTree } = await import('../services/github.js');

    const result = await getRepoTree('acme/internal');

    expect(result).toEqual({ error: PRIVATE_ERROR });
    expect(mockOctokit.git.getTree).not.toHaveBeenCalled();
  });

  it('refuses to read a file from a private repo', async () => {
    mockOctokit.repos.get.mockResolvedValue({ data: { private: true } });
    const { getFileContent } = await import('../services/github.js');

    const result = await getFileContent('acme/internal', 'src/index.ts');

    expect(result).toEqual({ error: PRIVATE_ERROR });
    expect(mockOctokit.repos.getContent).not.toHaveBeenCalled();
  });

  it('refuses when visibility cannot be determined', async () => {
    mockOctokit.repos.get.mockRejectedValue(new Error('socket hang up'));
    const { getRepoTree } = await import('../services/github.js');

    const result = await getRepoTree('acme/unknown');

    expect(result).toEqual({ error: 'Unable to verify repository visibility. Try again later.' });
    expect(mockOctokit.git.getTree).not.toHaveBeenCalled();
  });

  it('reports a missing repo distinctly from a private one', async () => {
    mockOctokit.repos.get.mockRejectedValue(new Error('Not Found'));
    const { getRepoTree } = await import('../services/github.js');

    const result = await getRepoTree('acme/nope');

    expect(result).toEqual({ error: 'Repository not found. Check the URL and ensure it is public.' });
  });

  it('serves the tree for a verified public repo', async () => {
    mockOctokit.git.getRef.mockResolvedValue({ data: { object: { sha: 'abc123' } } });
    mockOctokit.git.getTree.mockResolvedValue({
      data: {
        tree: [
          { path: 'src/main.ts', type: 'blob', size: 120 },
          { path: 'apps/server/.env', type: 'blob', size: 40 },
          { path: 'src', type: 'tree' },
        ],
      },
    });
    const { getRepoTree } = await import('../services/github.js');

    const result = await getRepoTree('facebook/react', 'main');

    expect(result).toEqual([{ path: 'src/main.ts', type: 'blob', size: 120 }]);
  });

  // ─── Import ──────────────────────────────────────────────────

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

  it('refuses to import a private repo', async () => {
    mockOctokit.repos.get.mockResolvedValue({ data: { private: true } });
    const { importRepo } = await import('../services/github.js');

    const result = await importRepo('room1', 'acme/internal');

    expect(result).toEqual({ error: PRIVATE_ERROR });
  });
});
