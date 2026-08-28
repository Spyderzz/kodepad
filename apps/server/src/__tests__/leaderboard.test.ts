/**
 * College leaderboard fan-out tests.
 *
 * A leaderboard is read on every visit to a college page, so what matters here is
 * the shape of the fan-out, not the arithmetic: one pipelined round trip for the
 * breakdown hashes and one query for the profiles, however many entrants there
 * are. These tests fail if either ever goes back to being per-entrant.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockRedis, mockSupabase, pipelineCalls, hgetallKeys, selectFilters } = vi.hoisted(() => {
  const pipelines: number[] = [];
  const hkeys: string[] = [];
  const filters: Array<{ column: string; values: string[] }> = [];

  const hashes = new Map<string, Record<string, string>>();

  return {
    pipelineCalls: pipelines,
    hgetallKeys: hkeys,
    selectFilters: filters,
    mockRedis: {
      hashes,
      zrevrange: vi.fn(),
      hgetall: vi.fn(),
      pipeline: vi.fn(() => {
        pipelines.push(1);
        const queued: string[] = [];
        const chain = {
          hgetall: (key: string) => {
            queued.push(key);
            hkeys.push(key);
            return chain;
          },
          exec: () =>
            Promise.resolve(queued.map((key) => [null, hashes.get(key) ?? {}] as [null, unknown])),
        };
        return chain;
      }),
    },
    mockSupabase: {
      from: vi.fn(() => ({
        select: () => ({
          in: (column: string, values: string[]) => {
            filters.push({ column, values });
            return Promise.resolve({
              data: values.map((id) => ({
                id,
                username: `user-${id}`,
                display_name: `User ${id}`,
                avatar_url: null,
              })),
              error: null,
            });
          },
        }),
      })),
    },
  };
});

vi.mock('../services/redis.js', () => ({ redis: mockRedis }));
vi.mock('../services/supabase.js', () => ({ supabase: mockSupabase, supabaseRead: mockSupabase }));

const COLLEGE = 'college-1';
const WEEK = '2026-35';
const KEY = `college:leaderboard:${COLLEGE}:${WEEK}`;

/** Seed a board of `n` entrants, top-scoring first, as ZREVRANGE returns them. */
function seedBoard(n: number): string[] {
  const ids: string[] = [];
  const withScores: string[] = [];
  for (let i = 0; i < n; i += 1) {
    const id = `u${i}`;
    ids.push(id);
    withScores.push(id, String(1000 - i));
  }
  mockRedis.zrevrange.mockResolvedValue(withScores);
  return ids;
}

beforeEach(() => {
  vi.clearAllMocks();
  pipelineCalls.length = 0;
  hgetallKeys.length = 0;
  selectFilters.length = 0;
  mockRedis.hashes.clear();
});

describe('getLeaderboard', () => {
  it('reads 50 entrants with one pipeline and one profile query', async () => {
    const ids = seedBoard(50);
    const { getLeaderboard } = await import('../services/collegeCommunity.js');

    const entries = await getLeaderboard(COLLEGE, WEEK);

    expect(entries).toHaveLength(50);
    // The fan-out, not the arithmetic: one round trip each, not one per entrant.
    expect(pipelineCalls).toHaveLength(1);
    expect(hgetallKeys).toHaveLength(50);
    expect(mockRedis.hgetall).not.toHaveBeenCalled();
    expect(selectFilters).toEqual([{ column: 'id', values: ids }]);
  });

  it('ranks by score order and hydrates each profile onto its own row', async () => {
    seedBoard(3);
    const { getLeaderboard } = await import('../services/collegeCommunity.js');

    const entries = await getLeaderboard(COLLEGE, WEEK);

    expect(entries.map((e) => [e.rank, e.user_id, e.score])).toEqual([
      [1, 'u0', 1000],
      [2, 'u1', 999],
      [3, 'u2', 998],
    ]);
    expect(entries.map((e) => e.username)).toEqual(['user-u0', 'user-u1', 'user-u2']);
  });

  it('keeps each entrant with their own breakdown', async () => {
    seedBoard(2);
    mockRedis.hashes.set(`${KEY}:breakdown:u0`, { room_create: '10', room_join: '4' });
    mockRedis.hashes.set(`${KEY}:breakdown:u1`, { execution_run: '7' });
    const { getLeaderboard } = await import('../services/collegeCommunity.js');

    const entries = await getLeaderboard(COLLEGE, WEEK);

    expect(entries[0].breakdown).toEqual({
      room_create: 10,
      contribution_approved: 0,
      execution_run: 0,
      room_join: 4,
    });
    expect(entries[1].breakdown).toEqual({
      room_create: 0,
      contribution_approved: 0,
      execution_run: 7,
      room_join: 0,
    });
  });

  it('reads a missing breakdown hash as zeroes rather than dropping the entrant', async () => {
    seedBoard(1);
    const { getLeaderboard } = await import('../services/collegeCommunity.js');

    const entries = await getLeaderboard(COLLEGE, WEEK);

    expect(entries).toHaveLength(1);
    expect(entries[0].breakdown.room_create).toBe(0);
  });

  it('touches neither backend for an empty board', async () => {
    mockRedis.zrevrange.mockResolvedValue([]);
    const { getLeaderboard } = await import('../services/collegeCommunity.js');

    expect(await getLeaderboard(COLLEGE, WEEK)).toEqual([]);
    expect(pipelineCalls).toHaveLength(0);
    expect(mockSupabase.from).not.toHaveBeenCalled();
  });
});
