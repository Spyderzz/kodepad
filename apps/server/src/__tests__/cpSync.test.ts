/**
 * Nightly CP stats sync tests.
 *
 * The sync used to walk `user_cp_accounts` one row at a time, sleeping 200 ms
 * between each and issuing its own `UPDATE`, so 2,000 linked accounts held the job
 * for over fifteen minutes. These tests pin the replacement: ten fetches in
 * flight, one write per batch, and a stat the platform did not report leaves the
 * value already stored alone instead of nulling it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { mockSupabase } = vi.hoisted(() => ({ mockSupabase: { from: vi.fn() } }));

vi.mock('../services/supabase.js', () => ({ supabase: mockSupabase }));

/** How many fetches the sync is allowed to have in flight at once. */
const CONCURRENCY = 10;

/** The pause the sync takes between batches, in milliseconds. */
const CHUNK_DELAY_MS = 200;

/** A stored account row, as the sync selects it. */
function account(i: number, extra: Record<string, unknown> = {}) {
  return {
    id: `acc-${i}`,
    user_id: `user-${i}`,
    platform: 'codeforces',
    handle: `handle-${i}`,
    rating: 1500,
    max_rating: 1600,
    solved_count: 300,
    ...extra,
  };
}

/** A Supabase stub that records the select columns and every batched write. */
function supabaseStub(
  accounts: unknown,
  opts: { selectError?: { message: string }; writeError?: { message: string } } = {},
) {
  const selects: string[] = [];
  const writes: Array<{ rows: Array<Record<string, unknown>>; options: unknown }> = [];

  mockSupabase.from = vi.fn(() => ({
    select: vi.fn((cols: string) => {
      selects.push(cols);
      return Promise.resolve({ data: accounts, error: opts.selectError ?? null });
    }),
    upsert: vi.fn((rows: Array<Record<string, unknown>>, options: unknown) => {
      writes.push({ rows, options });
      return Promise.resolve({ error: opts.writeError ?? null });
    }),
  }));

  return {
    selects,
    writes,
    /** Every row written, across all batches, in order. */
    rows: () => writes.flatMap((w) => w.rows),
    /** The row written for a given account id. */
    row: (id: string) => writes.flatMap((w) => w.rows).find((r) => r.id === id),
  };
}

/** A Codeforces `user.info` payload, or a refusal when `user` is null. */
function codeforces(user: Record<string, unknown> | null) {
  return user ? { status: 'OK', result: [user] } : { status: 'FAILED' };
}

/** Stub `fetch`, recording how many calls overlap. */
function fetchStub(payload: unknown, latencyMs = 5) {
  const seen = { calls: 0, inFlight: 0, peak: 0 };

  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      seen.calls += 1;
      seen.inFlight += 1;
      seen.peak = Math.max(seen.peak, seen.inFlight);
      if (latencyMs > 0) await new Promise((r) => setTimeout(r, latencyMs));
      seen.inFlight -= 1;
      return { ok: true, json: async () => payload } as Response;
    }),
  );

  return seen;
}

async function sync() {
  const { syncAllCpStats } = await import('../services/cpClients.js');
  return syncAllCpStats();
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('syncAllCpStats — batching', () => {
  it('keeps ten fetches in flight instead of one', async () => {
    const accounts = Array.from({ length: 25 }, (_, i) => account(i));
    supabaseStub(accounts);
    const seen = fetchStub(codeforces({ rating: 1700, maxRating: 1800, solvedCount: 400 }));

    const out = await sync();

    expect(seen.calls).toBe(25);
    // Sequential would peak at 1; a naive Promise.all over the whole table at 25.
    expect(seen.peak).toBe(CONCURRENCY);
    expect(out).toEqual({ total: 25, updated: 25, failed: 0 });
  });

  it('writes one batch per chunk rather than one update per account', async () => {
    const stub = supabaseStub(Array.from({ length: 25 }, (_, i) => account(i)));
    fetchStub(codeforces({ rating: 1700 }));

    await sync();

    // 25 accounts: three writes, not twenty-five.
    expect(stub.writes.map((w) => w.rows.length)).toEqual([10, 10, 5]);
    expect(stub.writes[0].options).toEqual({ onConflict: 'id' });
  });

  it('gives every row in a batch the same columns', async () => {
    // PostgREST compiles one INSERT per batch and rejects a payload whose objects
    // disagree about their columns, so a partial row would fail the whole write.
    const stub = supabaseStub([
      account(1),
      account(2, { rating: null, max_rating: null, solved_count: null }),
    ]);
    fetchStub(codeforces({ rating: 1700 }));

    await sync();

    const signatures = stub.rows().map((r) => Object.keys(r).sort().join(','));
    expect(new Set(signatures).size).toBe(1);
  });

  it('does not pause after the final batch', async () => {
    const pauses = vi.spyOn(global, 'setTimeout');
    supabaseStub(Array.from({ length: 25 }, (_, i) => account(i)));
    fetchStub(codeforces({ rating: 1700 }), 0);

    await sync();

    const chunkPauses = pauses.mock.calls.filter(([, ms]) => ms === CHUNK_DELAY_MS);
    // Three batches, two gaps between them.
    expect(chunkPauses).toHaveLength(2);
    pauses.mockRestore();
  });
});

describe('syncAllCpStats — what it writes back', () => {
  it('records the stats the platform reported', async () => {
    const stub = supabaseStub([account(1)]);
    fetchStub(codeforces({ rating: 1700, maxRating: 1800, solvedCount: 400 }));

    await sync();

    const row = stub.row('acc-1');
    expect(row).toMatchObject({
      rating: 1700,
      max_rating: 1800,
      solved_count: 400,
      verified: true,
      user_id: 'user-1',
      platform: 'codeforces',
      handle: 'handle-1',
    });
    expect(typeof row?.last_synced_at).toBe('string');
  });

  it('keeps a stored rating when the platform reports nothing', async () => {
    const stub = supabaseStub([account(1)]);
    // An API outage and a legitimately unrated account both answer with no fields,
    // and the sequential version wrote those blanks straight over good data.
    fetchStub(codeforces(null));

    await sync();

    expect(stub.row('acc-1')).toMatchObject({
      rating: 1500,
      max_rating: 1600,
      solved_count: 300,
    });
  });

  it('leaves a column null when nothing has ever been stored for it', async () => {
    const stub = supabaseStub([account(1, { rating: null, max_rating: null, solved_count: null })]);
    fetchStub(codeforces({ solvedCount: 12 }));

    await sync();

    expect(stub.row('acc-1')).toMatchObject({ rating: null, max_rating: null, solved_count: 12 });
  });

  it('selects the stored stats it needs to fall back on', async () => {
    const stub = supabaseStub([]);
    fetchStub(codeforces(null));

    await sync();

    for (const column of ['rating', 'max_rating', 'solved_count', 'user_id', 'platform', 'handle']) {
      expect(stub.selects[0]).toContain(column);
    }
  });
});

describe('syncAllCpStats — failures', () => {
  it('counts an unknown platform as failed without dropping its batch', async () => {
    const stub = supabaseStub([account(1), account(2, { platform: 'topcoder' })]);
    fetchStub(codeforces({ rating: 1700 }));

    const out = await sync();

    expect(out).toEqual({ total: 2, updated: 1, failed: 1 });
    expect(stub.rows().map((r) => r.id)).toEqual(['acc-1']);
  });

  it('counts every row of a failed batch write as failed', async () => {
    supabaseStub(Array.from({ length: 12 }, (_, i) => account(i)), {
      writeError: { message: 'deadlock detected' },
    });
    fetchStub(codeforces({ rating: 1700 }));

    const out = await sync();

    expect(out).toEqual({ total: 12, updated: 0, failed: 12 });
  });

  it('reports zeroes and writes nothing when the account query fails', async () => {
    const stub = supabaseStub(null, { selectError: { message: 'permission denied' } });
    const seen = fetchStub(codeforces({ rating: 1700 }));

    const out = await sync();

    expect(out).toEqual({ total: 0, updated: 0, failed: 0 });
    expect(stub.writes).toHaveLength(0);
    expect(seen.calls).toBe(0);
  });

  it('writes nothing when no accounts are linked', async () => {
    const stub = supabaseStub([]);
    const seen = fetchStub(codeforces({ rating: 1700 }));

    const out = await sync();

    expect(out).toEqual({ total: 0, updated: 0, failed: 0 });
    expect(stub.writes).toHaveLength(0);
    expect(seen.calls).toBe(0);
  });
});
