/**
 * Config validation for the pooler and CDN settings.
 *
 * Both are values a deployment gets wrong quietly: a direct connection string in the
 * pooler slot still connects, and an unset CDN still plays recordings back. Startup
 * validation is the only place either mistake becomes visible, so these pin what it
 * says and — as importantly — what it stays quiet about.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';

const OVERRIDDEN = [
  'NODE_ENV',
  'SPACES_CDN_URL',
  'SPACES_ACCESS_KEY',
  'SPACES_SECRET_KEY',
  'DATABASE_POOL_URL',
  'DATABASE_POOL_MAX',
  'SUPABASE_READ_URL',
] as const;

const original = new Map(OVERRIDDEN.map((key) => [key, process.env[key]]));

/** Reload `lib/config.js` under a set of env overrides. */
async function loadConfig(env: Partial<Record<(typeof OVERRIDDEN)[number], string>>) {
  for (const key of OVERRIDDEN) delete process.env[key];
  Object.assign(process.env, env);
  vi.resetModules();
  return import('../lib/config.js');
}

afterEach(() => {
  for (const [key, value] of original) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  vi.resetModules();
});

describe('SPACES_CDN_URL', () => {
  it('strips trailing slashes so a key can be appended directly', async () => {
    const { config } = await loadConfig({ SPACES_CDN_URL: 'https://cdn.kodepad.test///' });

    // Left on, every playback URL would carry a doubled slash — a different cache key
    // at the edge for the same object, and on some origins a different object.
    expect(config.spaces.cdn_url).toBe('https://cdn.kodepad.test');
  });

  it('warns in production when there is no edge in front of the Space', async () => {
    const { validateConfig } = await loadConfig({
      NODE_ENV: 'production',
      SPACES_ACCESS_KEY: 'key',
      SPACES_SECRET_KEY: 'secret',
    });

    expect(validateConfig().join('\n')).toContain('SPACES_CDN_URL');
  });

  it('says nothing once an edge is configured', async () => {
    const { validateConfig } = await loadConfig({
      NODE_ENV: 'production',
      SPACES_ACCESS_KEY: 'key',
      SPACES_SECRET_KEY: 'secret',
      SPACES_CDN_URL: 'https://cdn.kodepad.test',
    });

    expect(validateConfig().join('\n')).not.toContain('SPACES_CDN_URL');
  });
});

describe('DATABASE_POOL_URL', () => {
  it('warns when it looks like the direct connection string', async () => {
    const { validateConfig } = await loadConfig({
      NODE_ENV: 'production',
      DATABASE_POOL_URL: 'postgresql://u:p@db.test.supabase.co:5432/postgres',
    });

    // Port 5432 is Supabase's session/direct endpoint: one server connection held per
    // client, which is the pool not being a pool.
    expect(validateConfig().join('\n')).toContain('transaction-mode pooler');
  });

  it.each([
    ['a Supavisor transaction port', 'postgresql://u:p@pool.test.supabase.com:6543/postgres'],
    ['a PgBouncer port', 'postgresql://u:p@pgbouncer:6432/kodepad'],
    ['an explicit driver flag', 'postgresql://u:p@pool.test:5432/postgres?pgbouncer=true'],
  ])('accepts %s', async (_label, uri) => {
    const { validateConfig } = await loadConfig({
      NODE_ENV: 'production',
      DATABASE_POOL_URL: uri,
    });

    expect(validateConfig().join('\n')).not.toContain('transaction-mode pooler');
  });

  it('stays quiet outside production', async () => {
    const { validateConfig } = await loadConfig({
      DATABASE_POOL_URL: 'postgresql://u:p@localhost:5432/kodepad',
    });

    // A developer pointing straight at local Postgres is not a misconfiguration.
    expect(validateConfig().join('\n')).not.toContain('transaction-mode pooler');
  });

  it('flags a per-process ceiling that defeats the pooler, in any environment', async () => {
    const { validateConfig } = await loadConfig({
      DATABASE_POOL_URL: 'postgresql://u:p@pgbouncer:6432/kodepad',
      DATABASE_POOL_MAX: '50',
    });

    expect(validateConfig().join('\n')).toContain('DATABASE_POOL_MAX');
  });

  it('says nothing about a pool nobody configured', async () => {
    const { validateConfig } = await loadConfig({
      NODE_ENV: 'production',
      DATABASE_POOL_URL: '',
      DATABASE_POOL_MAX: '10',
    });

    const warnings = validateConfig().join('\n');
    expect(warnings).not.toContain('DATABASE_POOL_MAX');
    expect(warnings).not.toContain('transaction-mode pooler');
  });
});
