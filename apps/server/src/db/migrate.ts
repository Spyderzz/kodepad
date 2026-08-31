/**
 * Migration Runner
 *
 * Applies every `.sql` file in `migrations/` that the database has not seen yet,
 * in filename order, and records what it applied in a `schema_migrations` ledger.
 *
 *   npm run migrate -w @kodepad/server              # apply pending migrations
 *   npm run migrate -w @kodepad/server -- --dry-run # list them, change nothing
 *   npm run migrate -w @kodepad/server -- --baseline # record as applied, run none
 *   npm run migrate -w @kodepad/server -- --allow-pooler # override the pooler guard
 *
 * Deliberately does not import `lib/config.js`: that module requires every
 * application secret at import time, and migrations run in deploy and CI
 * contexts where only the database URL is present.
 *
 * `DATABASE_URL` is Supabase's Postgres connection string — Project Settings →
 * Database → Connection string → URI. The service-role key cannot be used here:
 * PostgREST exposes no DDL, so schema changes need a real Postgres connection.
 */
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import { Client } from 'pg';

dotenv.config();

const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

/**
 * Serializes concurrent runners. Two deploys landing together would otherwise
 * both read an empty ledger and both apply the same file. The key is arbitrary
 * but must stay fixed — it only has to collide with other copies of this script.
 */
const ADVISORY_LOCK_KEY = 8_675_309;

const LEDGER_DDL = `
  CREATE TABLE IF NOT EXISTS schema_migrations (
    filename   TEXT PRIMARY KEY,
    checksum   TEXT NOT NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
`;

interface Migration {
  filename: string;
  sql: string;
  checksum: string;
}

function checksum(sql: string): string {
  // Line endings are normalized first so a file checked out with CRLF is not
  // reported as drift against the same file applied from a LF checkout.
  return createHash('sha256').update(sql.replace(/\r\n/g, '\n'), 'utf8').digest('hex');
}

async function loadMigrations(): Promise<Migration[]> {
  let entries: string[];
  try {
    entries = await readdir(MIGRATIONS_DIR);
  } catch {
    // `tsc` does not copy `.sql` files, so a compiled build has no migrations
    // beside it. The npm script runs this from source via tsx for that reason.
    throw new Error(`Migrations directory not found: ${MIGRATIONS_DIR}. Run this script from source.`);
  }

  const files = entries.filter((f) => f.endsWith('.sql')).sort();

  return Promise.all(
    files.map(async (filename) => {
      const sql = await readFile(path.join(MIGRATIONS_DIR, filename), 'utf8');
      return { filename, sql, checksum: checksum(sql) };
    }),
  );
}

/**
 * Does this connection string look like a transaction-mode pooler?
 *
 * Migrations are the one thing in this codebase that must not run through one. Two
 * mechanisms here break silently rather than loudly:
 *
 *   - `pg_advisory_lock` is scoped to a session. Under transaction pooling the lock
 *     is taken on whichever server connection served that statement and released the
 *     moment it is returned to the pool, so two deploys migrating at once would each
 *     believe they hold it and would apply the same file twice.
 *   - Each migration is a `BEGIN`, the file, a ledger `INSERT`, then `COMMIT` across
 *     four round trips. A pooler is free to route those to different connections,
 *     which turns "applied atomically or not at all" into "half-applied, unrecorded".
 *
 * Neither fails visibly, which is what makes a guard worth having. Supabase serves
 * transaction mode on 6543 and session mode on 5432 of the same pooler host;
 * PgBouncer's convention is 6432, and drivers that must disable prepared statements
 * pass `pgbouncer=true`. None of these is authoritative — the pool mode lives in the
 * pooler's own configuration — so this is a refusal that can be overridden, not a
 * verdict.
 */
export function looksLikeTransactionPooler(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    if (parsed.port === '6543' || parsed.port === '6432') return true;
    if (parsed.searchParams.get('pgbouncer') === 'true') return true;
    return parsed.searchParams.get('pool_mode') === 'transaction';
  } catch {
    // Unparseable is `pg`'s problem to report, with its own error.
    return false;
  }
}

export async function migrate(
  options: { dryRun?: boolean; baseline?: boolean; allowPooler?: boolean } = {},
): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      'DATABASE_URL is not set. Copy it from Supabase → Project Settings → Database → Connection string (URI).',
    );
  }

  const allowPooler = options.allowPooler === true || process.env.MIGRATE_ALLOW_POOLER === '1';
  if (!allowPooler && looksLikeTransactionPooler(connectionString)) {
    throw new Error(
      'DATABASE_URL looks like a transaction-mode pooler (port 6543/6432 or pgbouncer=true). '
        + 'Advisory locking and per-file transactions do not hold there, so a concurrent deploy '
        + 'could apply a migration twice or leave one half-applied. Use the direct or session-mode '
        + 'connection string (Supabase: port 5432), or pass --allow-pooler / MIGRATE_ALLOW_POOLER=1 '
        + 'if the endpoint really is session-pooled.',
    );
  }

  const migrations = await loadMigrations();
  if (migrations.length === 0) {
    console.log('No migration files found.');
    return;
  }

  const client = new Client({ connectionString });
  await client.connect();

  try {
    await client.query(LEDGER_DDL);
    await client.query('SELECT pg_advisory_lock($1)', [ADVISORY_LOCK_KEY]);

    const { rows } = await client.query<{ filename: string; checksum: string }>(
      'SELECT filename, checksum FROM schema_migrations',
    );
    const applied = new Map(rows.map((r) => [r.filename, r.checksum]));

    // An applied file whose contents changed means the database and the
    // repository disagree about what the schema is. Editing a shipped migration
    // is the usual cause; the fix is a new migration, so stop rather than guess.
    const drifted = migrations.filter(
      (m) => applied.has(m.filename) && applied.get(m.filename) !== m.checksum,
    );
    if (drifted.length > 0) {
      throw new Error(
        `Already-applied migrations were modified: ${drifted.map((m) => m.filename).join(', ')}. ` +
          'Add a new migration instead of editing an applied one.',
      );
    }

    const pending = migrations.filter((m) => !applied.has(m.filename));

    if (pending.length === 0) {
      console.log(`Up to date — ${applied.size} migration(s) applied.`);
      return;
    }

    if (options.dryRun) {
      console.log(`${pending.length} pending migration(s):`);
      for (const m of pending) console.log(`  ${m.filename}`);
      return;
    }

    // Adopting the ledger on a database whose schema was applied by hand: record
    // the files as applied without running them.
    if (options.baseline) {
      for (const m of pending) {
        await client.query(
          'INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)',
          [m.filename, m.checksum],
        );
        console.log(`  baselined ${m.filename}`);
      }
      console.log(`Baselined ${pending.length} migration(s) — nothing was executed.`);
      return;
    }

    for (const m of pending) {
      // One transaction per file: a migration either lands whole and gets its
      // ledger row, or leaves the database exactly as it was.
      await client.query('BEGIN');
      try {
        await client.query(m.sql);
        await client.query(
          'INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)',
          [m.filename, m.checksum],
        );
        await client.query('COMMIT');
        console.log(`  applied ${m.filename}`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`${m.filename} failed: ${(err as Error).message}`);
      }
    }

    console.log(`Applied ${pending.length} migration(s).`);
  } finally {
    // Releasing is best-effort: the lock is session-scoped, so disconnecting
    // drops it anyway.
    await client.query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_KEY]).catch(() => undefined);
    await client.end();
  }
}

const invokedDirectly = process.argv[1] !== undefined
  && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const args = process.argv.slice(2);
  migrate({
    dryRun: args.includes('--dry-run'),
    baseline: args.includes('--baseline'),
    allowPooler: args.includes('--allow-pooler'),
  }).then(
    () => process.exit(0),
    (err: Error) => {
      console.error(`Migration failed: ${err.message}`);
      process.exit(1);
    },
  );
}
