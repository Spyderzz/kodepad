/**
 * Pooled direct-Postgres access.
 *
 * The application's own queries go over PostgREST, which multiplexes them across
 * Supabase's own connections — nothing in a request path opens a socket to Postgres.
 * What does need one is the surface PostgREST cannot express: migrations, and any
 * future maintenance or analytics job that has to run real SQL. Those are exactly the
 * places where connections are opened, used briefly, and abandoned, which is what
 * exhausts a Postgres \`max_connections\` budget when several PM2 workers do it at once.
 *
 * This is that budget, held in one place: a lazily-created pool, sized deliberately
 * small because a transaction pooler in front of it is doing the real multiplexing,
 * and absent entirely until \`DATABASE_POOL_URL\` is set. An unconfigured deployment
 * pays nothing and behaves exactly as it did before.
 *
 * Transaction-mode constraints are load-bearing here, not incidental:
 *   - No named prepared statements. PgBouncer hands the next statement to whichever
 *     server connection is free, which is not the one the statement was prepared on.
 *     \`pg\` only names a query when \`name\` is passed, so this never passes it.
 *   - No \`statement_timeout\` in the connection options. It is a startup parameter,
 *     and a pooler rejects startup parameters it has not been told to ignore, so the
 *     connection fails rather than the query. \`query_timeout\` is enforced by the
 *     driver on its own side and works anywhere.
 *   - No session state. Anything set with \`SET\`, an advisory lock, or a \`LISTEN\`
 *     belongs to a server connection that is handed to someone else at COMMIT.
 *     \`withPooledClient\` exists for work that must stay on one connection, and it
 *     is documented as needing a session-mode endpoint.
 */
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { config } from '../lib/config.js';
import { logger } from '../lib/logger.js';

let pool: Pool | null = null;

/** Is there a direct-SQL endpoint configured at all? */
export function isPooledSqlEnabled(): boolean {
  return config.database.pool_url !== '';
}

/**
 * The process-wide pool, created on first use.
 *
 * Lazy on purpose: importing this module must not open sockets, or every suite and
 * every one-off script would connect to a database it never queries.
 */
function getPool(): Pool {
  if (pool) return pool;

  if (!isPooledSqlEnabled()) {
    throw new Error(
      'DATABASE_POOL_URL is not set — direct SQL is unavailable. Guard callers with isPooledSqlEnabled().',
    );
  }

  pool = new Pool({
    connectionString: config.database.pool_url,
    // Small by design. The pooler multiplexes, so a large per-process ceiling does
    // not buy throughput; it moves the queue from this process into the pooler and
    // makes one worker able to starve the others.
    max: config.database.pool_max,
    idleTimeoutMillis: config.database.pool_idle_ms,
    connectionTimeoutMillis: config.database.connect_timeout_ms,
    // Driver-side, so it survives a pooler that rejects startup parameters.
    query_timeout: config.database.query_timeout_ms,
    // Shows up in pg_stat_activity, which is how a leaked connection gets traced
    // back to a process rather than to "some client".
    application_name: 'kodepad-server',
  });

  // A pool that throws on an idle client's error takes the process down with it,
  // which is the wrong response to a pooler restarting: the client is discarded and
  // the next checkout opens a fresh one.
  pool.on('error', (err) => {
    logger.error('Idle pooled Postgres client errored', { error: err.message });
  });

  logger.info('Postgres pool created', {
    max: config.database.pool_max,
    query_timeout_ms: config.database.query_timeout_ms,
  });

  return pool;
}

/**
 * Run one statement on a pooled connection.
 *
 * One statement per checkout is what makes this safe under transaction pooling: the
 * connection is released at the end of it, and nothing carries over.
 */
export async function pooledQuery<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = [],
): Promise<QueryResult<T>> {
  return getPool().query<T>(sql, params);
}

/**
 * Hold one pooled connection for the duration of `fn`.
 *
 * For multi-statement work that genuinely needs a single session — a transaction, a
 * temp table, an advisory lock. Under a transaction-mode pooler the guarantee this
 * looks like it gives does not hold past a COMMIT, so a caller that needs it must be
 * pointed at a session-mode endpoint. The client is always released, including when
 * `fn` throws, or the pool leaks one connection per failure until it is empty.
 */
export async function withPooledClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

/**
 * Health of the pooled endpoint: `null` when there is none configured.
 *
 * Three states, not two. A deployment without `DATABASE_POOL_URL` is not unhealthy,
 * so `/health` must be able to tell "no pooler here" apart from "the pooler is down"
 * — otherwise turning the feature off would report the server as degraded forever.
 */
export async function checkPooledDbConnection(): Promise<boolean | null> {
  if (!isPooledSqlEnabled()) return null;

  try {
    await pooledQuery('SELECT 1');
    return true;
  } catch (err) {
    logger.error('Pooled Postgres check failed', { error: (err as Error).message });
    return false;
  }
}

/**
 * Drain the pool on shutdown.
 *
 * Without this a rolling restart leaves its connections on the pooler until they time
 * out, so the replacement process competes with the corpse of the old one for a pool
 * that is already full. Safe to call when nothing was ever created.
 */
export async function closePool(): Promise<void> {
  if (!pool) return;
  const draining = pool;
  // Cleared first: a query racing the shutdown creates a new pool rather than
  // queueing on one that is closing and will never answer.
  pool = null;
  try {
    await draining.end();
    logger.info('Postgres pool drained');
  } catch (err) {
    logger.error('Failed to drain Postgres pool', { error: (err as Error).message });
  }
}
