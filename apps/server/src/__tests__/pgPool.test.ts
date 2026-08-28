/**
 * Pooled Postgres tests.
 *
 * The pool exists so the direct-SQL surface cannot exhaust Postgres' connection
 * budget, and it has to be invisible when nothing configures it. These pin both: what
 * the pool is created with — including the two options a transaction pooler would
 * reject or silently break — and that an unconfigured deployment never opens a socket.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { testConfig } from './fixtures/config.js';

const { PoolMock, pools } = vi.hoisted(() => {
  const created: Array<Record<string, unknown>> = [];
  class Pool {
    public query = vi.fn().mockResolvedValue({ rows: [], rowCount: 0 });
    public connect = vi.fn();
    public end = vi.fn().mockResolvedValue(undefined);
    public on = vi.fn();
    public handlers: Record<string, (err: Error) => void> = {};

    constructor(public options: Record<string, unknown>) {
      created.push(this as unknown as Record<string, unknown>);
      this.on = vi.fn((event: string, fn: (err: Error) => void) => {
        this.handlers[event] = fn;
        return this;
      });
    }
  }
  return { PoolMock: Pool, pools: created };
});

vi.mock('pg', () => ({ Pool: PoolMock }));

const mockConfig = { ...testConfig, database: { ...testConfig.database } };
vi.mock('../lib/config.js', () => ({ config: mockConfig }));

/** The pools created so far, newest last. */
function lastPool() {
  return pools[pools.length - 1] as unknown as InstanceType<typeof PoolMock>;
}

/** Fresh module, so the process-wide pool starts unset. */
async function loadPgPool() {
  vi.resetModules();
  return import('../services/pgPool.js');
}

beforeEach(() => {
  pools.length = 0;
  mockConfig.database = { ...testConfig.database };
});

describe('unconfigured', () => {
  it('reports itself off', async () => {
    const { isPooledSqlEnabled } = await loadPgPool();

    expect(isPooledSqlEnabled()).toBe(false);
  });

  it('opens no socket on import or health check', async () => {
    const { checkPooledDbConnection } = await loadPgPool();

    // `null`, not `false`: no pooler configured is not a pooler that is down, and
    // `/health` has to be able to tell those apart.
    expect(await checkPooledDbConnection()).toBeNull();
    expect(pools).toHaveLength(0);
  });

  it('tells a caller what to guard on instead of connecting anyway', async () => {
    const { pooledQuery } = await loadPgPool();

    await expect(pooledQuery('SELECT 1')).rejects.toThrow('isPooledSqlEnabled');
    expect(pools).toHaveLength(0);
  });

  it('drains nothing without failing', async () => {
    const { closePool } = await loadPgPool();

    await expect(closePool()).resolves.toBeUndefined();
  });
});

describe('configured', () => {
  beforeEach(() => {
    mockConfig.database.pool_url = 'postgresql://u:p@pgbouncer:6432/kodepad';
  });

  it('creates the pool once, on first use', async () => {
    const { pooledQuery, isPooledSqlEnabled } = await loadPgPool();

    expect(isPooledSqlEnabled()).toBe(true);
    // Importing must not connect, or every suite and one-off script would.
    expect(pools).toHaveLength(0);

    await pooledQuery('SELECT 1');
    await pooledQuery('SELECT 2');

    expect(pools).toHaveLength(1);
  });

  it('bounds the pool the way a pooler in front of it expects', async () => {
    const { pooledQuery } = await loadPgPool();

    await pooledQuery('SELECT 1');

    expect(lastPool().options).toMatchObject({
      connectionString: 'postgresql://u:p@pgbouncer:6432/kodepad',
      max: 10,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 5_000,
      query_timeout: 8_000,
      application_name: 'kodepad-server',
    });
  });

  it('sets no startup parameter a transaction pooler would reject', async () => {
    const { pooledQuery } = await loadPgPool();

    await pooledQuery('SELECT 1');

    // `statement_timeout` is sent at connection setup; PgBouncer refuses startup
    // parameters it has not been told to ignore, so the connection fails rather than
    // the query. The driver-side `query_timeout` above is the pooler-safe equivalent.
    expect(lastPool().options).not.toHaveProperty('statement_timeout');
    expect(lastPool().options).not.toHaveProperty('options');
  });

  it('passes a query unnamed, so it is never a server-side prepared statement', async () => {
    const { pooledQuery } = await loadPgPool();

    await pooledQuery('SELECT * FROM users WHERE id = $1', ['u1']);

    // A named statement is prepared on one server connection and executed on whichever
    // one the pooler hands over next, which fails as "prepared statement does not exist".
    expect(lastPool().query).toHaveBeenCalledWith('SELECT * FROM users WHERE id = $1', ['u1']);
  });

  it('survives an idle client erroring instead of taking the process down', async () => {
    const { pooledQuery } = await loadPgPool();
    await pooledQuery('SELECT 1');

    // `pg` throws on an unhandled pool error; a pooler restarting is not fatal.
    expect(() => lastPool().handlers.error?.(new Error('connection terminated'))).not.toThrow();
  });
});

describe('checkPooledDbConnection', () => {
  beforeEach(() => {
    mockConfig.database.pool_url = 'postgresql://u:p@pgbouncer:6432/kodepad';
  });

  it('is healthy when the pooler answers', async () => {
    const { checkPooledDbConnection } = await loadPgPool();

    expect(await checkPooledDbConnection()).toBe(true);
    expect(lastPool().query).toHaveBeenCalledWith('SELECT 1', []);
  });

  it('is unhealthy, not fatal, when it does not', async () => {
    const { pooledQuery, checkPooledDbConnection } = await loadPgPool();
    await pooledQuery('SELECT 1');
    lastPool().query.mockRejectedValueOnce(new Error('pool timeout'));

    expect(await checkPooledDbConnection()).toBe(false);
  });
});

describe('withPooledClient', () => {
  beforeEach(() => {
    mockConfig.database.pool_url = 'postgresql://u:p@pgbouncer:6432/kodepad';
  });

  it('releases the client when the caller throws', async () => {
    const { withPooledClient, pooledQuery } = await loadPgPool();
    await pooledQuery('SELECT 1');
    const release = vi.fn();
    lastPool().connect.mockResolvedValue({ query: vi.fn(), release });

    await expect(
      withPooledClient(async () => {
        throw new Error('work failed');
      }),
    ).rejects.toThrow('work failed');

    // Without this the pool leaks one connection per failure until it is empty and
    // every later checkout waits out the connection timeout.
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('returns the caller its value and releases anyway', async () => {
    const { withPooledClient, pooledQuery } = await loadPgPool();
    await pooledQuery('SELECT 1');
    const release = vi.fn();
    lastPool().connect.mockResolvedValue({ query: vi.fn(), release });

    expect(await withPooledClient(async () => 'done')).toBe('done');
    expect(release).toHaveBeenCalledTimes(1);
  });
});

describe('closePool', () => {
  beforeEach(() => {
    mockConfig.database.pool_url = 'postgresql://u:p@pgbouncer:6432/kodepad';
  });

  it('drains the pool a shutdown is holding', async () => {
    const { pooledQuery, closePool } = await loadPgPool();
    await pooledQuery('SELECT 1');
    const drained = lastPool();

    await closePool();

    expect(drained.end).toHaveBeenCalledTimes(1);
  });

  it('lets a query racing the drain build a fresh pool', async () => {
    const { pooledQuery, closePool } = await loadPgPool();
    await pooledQuery('SELECT 1');
    await closePool();

    await pooledQuery('SELECT 1');

    // Queueing on a pool that is closing would wait for an answer that never comes.
    expect(pools).toHaveLength(2);
  });

  it('reports a failed drain without throwing out of shutdown', async () => {
    const { pooledQuery, closePool } = await loadPgPool();
    await pooledQuery('SELECT 1');
    lastPool().end.mockRejectedValueOnce(new Error('end failed'));

    await expect(closePool()).resolves.toBeUndefined();
  });
});
