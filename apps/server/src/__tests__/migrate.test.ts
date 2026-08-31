/**
 * Migration Runner Tests
 *
 * The runner is the thing that decides what the production schema is, so these
 * cover the decisions rather than the plumbing: what gets applied, in what
 * order, what is skipped, and what makes it refuse to run.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { pg, fs } = vi.hoisted(() => ({
  pg: {
    // Every query the runner issues, in order, so a test can assert on the
    // sequence (BEGIN → sql → ledger insert → COMMIT) and not just the calls.
    calls: [] as { sql: string; params?: unknown[] }[],
    ledger: [] as { filename: string; checksum: string }[],
    failOn: null as string | null,
    connected: false,
    ended: false,
  },
  fs: {
    files: new Map<string, string>(),
  },
}));

vi.mock('pg', () => ({
  Client: class {
    async connect() { pg.connected = true; }
    async end() { pg.ended = true; }
    async query(sql: string, params?: unknown[]) {
      pg.calls.push({ sql, params });
      if (pg.failOn && sql.includes(pg.failOn)) throw new Error('syntax error at or near "boom"');
      if (sql.startsWith('SELECT filename, checksum')) return { rows: [...pg.ledger] };
      if (sql.startsWith('INSERT INTO schema_migrations')) {
        pg.ledger.push({ filename: String(params?.[0]), checksum: String(params?.[1]) });
        return { rows: [] };
      }
      return { rows: [] };
    }
  },
}));

vi.mock('node:fs/promises', () => ({
  readdir: vi.fn(async () => [...fs.files.keys()]),
  readFile: vi.fn(async (p: string) => {
    const name = String(p).replace(/\\/g, '/').split('/').pop() ?? '';
    const content = fs.files.get(name);
    if (content === undefined) throw new Error(`ENOENT: ${name}`);
    return content;
  }),
}));

/** SQL the runner actually executed, excluding bookkeeping. */
function executedSql(): string[] {
  return pg.calls
    .map((c) => c.sql)
    .filter((sql) =>
      !sql.startsWith('SELECT')
      && !sql.startsWith('INSERT INTO schema_migrations')
      && !sql.includes('CREATE TABLE IF NOT EXISTS schema_migrations')
      && !['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql),
    );
}

describe('migrate', () => {
  beforeEach(() => {
    pg.calls = [];
    pg.ledger = [];
    pg.failOn = null;
    fs.files.clear();
    fs.files.set('001_first.sql', 'CREATE TABLE a ();');
    fs.files.set('002_second.sql', 'CREATE TABLE b ();');
    process.env.DATABASE_URL = 'postgresql://localhost:5432/test';
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  it('refuses to run without a connection string', async () => {
    const { migrate } = await import('../db/migrate.js');
    delete process.env.DATABASE_URL;

    await expect(migrate()).rejects.toThrow(/DATABASE_URL/);
  });

  it('creates the ledger before reading it', async () => {
    const { migrate } = await import('../db/migrate.js');
    await migrate();

    const ledgerCreate = pg.calls.findIndex((c) => c.sql.includes('CREATE TABLE IF NOT EXISTS schema_migrations'));
    const ledgerRead = pg.calls.findIndex((c) => c.sql.startsWith('SELECT filename, checksum'));
    expect(ledgerCreate).toBeGreaterThanOrEqual(0);
    expect(ledgerRead).toBeGreaterThan(ledgerCreate);
  });

  it('applies pending migrations in filename order', async () => {
    const { migrate } = await import('../db/migrate.js');
    // Insertion order is deliberately reversed — the runner must sort, not trust
    // whatever order the directory listing came back in.
    fs.files.clear();
    fs.files.set('002_second.sql', 'CREATE TABLE b ();');
    fs.files.set('001_first.sql', 'CREATE TABLE a ();');

    await migrate();

    expect(executedSql()).toEqual(['CREATE TABLE a ();', 'CREATE TABLE b ();']);
    expect(pg.ledger.map((r) => r.filename)).toEqual(['001_first.sql', '002_second.sql']);
  });

  it('wraps each migration and its ledger row in one transaction', async () => {
    const { migrate } = await import('../db/migrate.js');
    await migrate();

    const sequence = pg.calls
      .map((c) => c.sql)
      .filter((s) => ['BEGIN', 'COMMIT'].includes(s) || s.startsWith('CREATE TABLE a') || s.startsWith('INSERT INTO schema_migrations'));

    expect(sequence.slice(0, 4)).toEqual([
      'BEGIN',
      'CREATE TABLE a ();',
      expect.stringContaining('INSERT INTO schema_migrations'),
      'COMMIT',
    ]);
  });

  it('skips migrations already in the ledger', async () => {
    const { migrate } = await import('../db/migrate.js');
    const { createHash } = await import('node:crypto');
    const sum = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
    pg.ledger.push({ filename: '001_first.sql', checksum: sum('CREATE TABLE a ();') });

    await migrate();

    expect(executedSql()).toEqual(['CREATE TABLE b ();']);
  });

  it('rolls back and stops when a migration fails', async () => {
    const { migrate } = await import('../db/migrate.js');
    fs.files.set('001_first.sql', 'CREATE boom ();');
    pg.failOn = 'boom';

    await expect(migrate()).rejects.toThrow(/001_first\.sql failed/);

    expect(pg.calls.map((c) => c.sql)).toContain('ROLLBACK');
    // The second migration must not run on top of a failed first one.
    expect(executedSql()).not.toContain('CREATE TABLE b ();');
    expect(pg.ledger).toHaveLength(0);
  });

  it('refuses to run when an applied migration was edited', async () => {
    const { migrate } = await import('../db/migrate.js');
    pg.ledger.push({ filename: '001_first.sql', checksum: 'a-checksum-from-a-different-file' });

    await expect(migrate()).rejects.toThrow(/modified/);
    expect(executedSql()).toEqual([]);
  });

  it('ignores CRLF-only differences when checking for drift', async () => {
    const { migrate } = await import('../db/migrate.js');
    const { createHash } = await import('node:crypto');
    // Applied from a LF checkout; the file is now read back with CRLF.
    pg.ledger.push({
      filename: '001_first.sql',
      checksum: createHash('sha256').update('CREATE TABLE a ();\n', 'utf8').digest('hex'),
    });
    fs.files.set('001_first.sql', 'CREATE TABLE a ();\r\n');

    await expect(migrate()).resolves.toBeUndefined();
  });

  it('changes nothing on a dry run', async () => {
    const { migrate } = await import('../db/migrate.js');
    await migrate({ dryRun: true });

    expect(executedSql()).toEqual([]);
    expect(pg.ledger).toHaveLength(0);
  });

  it('records migrations without executing them when baselining', async () => {
    const { migrate } = await import('../db/migrate.js');
    await migrate({ baseline: true });

    expect(executedSql()).toEqual([]);
    expect(pg.ledger.map((r) => r.filename)).toEqual(['001_first.sql', '002_second.sql']);
  });

  it('releases the connection even when it fails', async () => {
    const { migrate } = await import('../db/migrate.js');
    pg.ended = false;
    pg.ledger.push({ filename: '001_first.sql', checksum: 'drifted' });

    await expect(migrate()).rejects.toThrow();
    expect(pg.ended).toBe(true);
  });

  it('takes an advisory lock so concurrent deploys serialize', async () => {
    const { migrate } = await import('../db/migrate.js');
    await migrate();

    expect(pg.calls.some((c) => c.sql.includes('pg_advisory_lock'))).toBe(true);
    expect(pg.calls.some((c) => c.sql.includes('pg_advisory_unlock'))).toBe(true);
  });

  // The lock above is exactly what a transaction pooler takes away: it belongs to a
  // session, and a session there lasts until the next COMMIT. Nothing errors — the
  // runner simply stops serializing anything — so the endpoint has to be refused.
  describe('pooler guard', () => {
    it.each([
      ['a Supavisor transaction port', 'postgresql://u:p@pool.supabase.com:6543/postgres'],
      ['a PgBouncer port', 'postgresql://u:p@pgbouncer:6432/kodepad'],
      ['an explicit driver flag', 'postgresql://u:p@pool.test:5432/postgres?pgbouncer=true'],
      ['a declared pool mode', 'postgresql://u:p@pool.test:5432/postgres?pool_mode=transaction'],
    ])('refuses %s before connecting', async (_label, uri) => {
      const { migrate } = await import('../db/migrate.js');
      process.env.DATABASE_URL = uri;
      pg.connected = false;

      await expect(migrate()).rejects.toThrow(/transaction-mode pooler/);
      // Refused up front: a half-applied migration is worse than an unapplied one.
      expect(pg.connected).toBe(false);
      expect(executedSql()).toEqual([]);
    });

    it('runs against the direct connection string', async () => {
      const { migrate } = await import('../db/migrate.js');
      process.env.DATABASE_URL = 'postgresql://u:p@db.test.supabase.co:5432/postgres';

      await expect(migrate()).resolves.toBeUndefined();
      expect(pg.ledger).toHaveLength(2);
    });

    it('can be overridden for an endpoint that really is session-pooled', async () => {
      const { migrate } = await import('../db/migrate.js');
      process.env.DATABASE_URL = 'postgresql://u:p@pgbouncer:6432/kodepad';

      // The port is a convention, not a fact — the pool mode lives in the pooler's
      // own config — so the guard is a refusal that can be overridden, not a verdict.
      await expect(migrate({ allowPooler: true })).resolves.toBeUndefined();
      expect(pg.ledger).toHaveLength(2);
    });

    it('takes the override from the environment for a deploy script', async () => {
      const { migrate } = await import('../db/migrate.js');
      process.env.DATABASE_URL = 'postgresql://u:p@pgbouncer:6432/kodepad';
      process.env.MIGRATE_ALLOW_POOLER = '1';

      try {
        await expect(migrate()).resolves.toBeUndefined();
      } finally {
        delete process.env.MIGRATE_ALLOW_POOLER;
      }
    });
  });
});
