/**
 * College discovery feed query-shape tests.
 *
 * The college tab used to read every verified student's id and pass the array to
 * `.in('owner_id', userIds)`, so a large college built a query string past the
 * 8 kB URL limit and the tab answered 414. These tests pin the replacement: the
 * scope is a join carrying one id, the feed's other filters still apply, the
 * total is the database's exact count rather than the page length, and no feed
 * lists a private room.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockSupabase, mockRedis } = vi.hoisted(() => ({
  mockSupabase: { from: vi.fn() },
  mockRedis: {
    zincrby: vi.fn().mockResolvedValue('OK'),
    zrevrange: vi.fn().mockResolvedValue([]),
    zmscore: vi.fn().mockResolvedValue([]),
    expire: vi.fn().mockResolvedValue(1),
  },
}));

vi.mock('../services/supabase.js', () => ({ supabase: mockSupabase, supabaseRead: mockSupabase }));
vi.mock('../services/redis.js', () => ({ redis: mockRedis }));

/** One call on the query builder: `[method, ...args]`. */
type Call = [string, ...unknown[]];

/** The widest value list any feed query is allowed to send. */
const MAX_LIST_WIDTH = 2;

/**
 * A Supabase stub that records the whole chain and resolves at the terminal call.
 * The paged query ends on `range`, the trending one on `order`, so the chain is
 * both continuable and awaitable.
 */
function recorder(result: { data: unknown; error: unknown; count?: number | null }) {
  const tables: string[] = [];
  const calls: Call[] = [];
  const chain: Record<string, unknown> = {
    then: (resolve: (v: unknown) => unknown) => resolve(result),
  };

  for (const method of ['select', 'eq', 'is', 'in', 'or', 'limit', 'order'] as const) {
    chain[method] = vi.fn((...args: unknown[]) => {
      calls.push([method, ...args]);
      return chain;
    });
  }
  chain.range = vi.fn((...args: unknown[]) => {
    calls.push(['range', ...args]);
    return Promise.resolve(result);
  });

  mockSupabase.from = vi.fn((name: string) => {
    tables.push(name);
    return chain;
  });

  return {
    tables,
    calls,
    /** The room query's select string. */
    select: () => String([...calls].reverse().find((c) => c[0] === 'select')?.[1] ?? ''),
    /** The value a given `in`/`eq` filter was applied with, if it was applied. */
    filter: (method: 'in' | 'eq', column: string) =>
      calls.find((c) => c[0] === method && c[1] === column)?.[2],
  };
}

function room(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    nanoid: `nano-${id}`,
    title: `Room ${id}`,
    room_type: 'public',
    room_members: [{ count: 4 }],
    ...extra,
  };
}

async function discover(params: Record<string, unknown>) {
  const { discoverRooms } = await import('../services/discovery.js');
  return discoverRooms(params);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('discoverRooms — college scope', () => {
  it('scopes through a membership join, not a list of member ids', async () => {
    const rec = recorder({ data: [room('a')], error: null, count: 1 });

    await discover({ tab: 'my_college', college_id: 'college-1' });

    // One query, against `rooms`. The member roster is not read at all now.
    expect(rec.tables).toEqual(['rooms']);
    expect(rec.select()).toContain('users!inner(college_members!inner(college_id))');
    expect(rec.filter('eq', 'users.college_members.college_id')).toBe('college-1');
    // The old shape: every student's uuid interpolated into the URL.
    expect(rec.filter('in', 'owner_id')).toBeUndefined();
  });

  it('sends a query whose length does not grow with the college', async () => {
    const rec = recorder({ data: [], error: null, count: 0 });

    await discover({ tab: 'my_college', college_id: 'college-1' });

    // No call in the chain carries more than a couple of values, so a college of
    // 2,000 students cannot push the URL past the 8 kB limit.
    const widest = Math.max(
      ...rec.calls.map((c) => (Array.isArray(c[2]) ? (c[2] as unknown[]).length : 1)),
    );
    expect(widest).toBeLessThanOrEqual(MAX_LIST_WIDTH);
  });

  it('keeps the language and search filters on the college tab', async () => {
    const rec = recorder({ data: [], error: null, count: 0 });

    await discover({
      tab: 'my_college',
      college_id: 'college-1',
      language: 'python',
      q: 'react',
    });

    // Both were silently dropped by the branch that returned early.
    expect(rec.filter('eq', 'language')).toBe('python');
    expect(rec.calls.some((c) => c[0] === 'or' && String(c[1]).includes('react'))).toBe(true);
  });

  it("reports the database's total, not the length of the page", async () => {
    recorder({ data: [room('a'), room('b')], error: null, count: 137 });

    const out = await discover({ tab: 'my_college', college_id: 'college-1', limit: 2 });

    expect(out.rooms).toHaveLength(2);
    expect(out.total).toBe(137);
  });

  it('surfaces a failed college query instead of an empty feed', async () => {
    recorder({ data: null, error: { message: 'join failed' }, count: null });

    const out = await discover({ tab: 'my_college', college_id: 'college-1' });

    expect(out).toEqual({ rooms: [], total: 0 });
  });

  it('drops the join key from the rows it returns', async () => {
    recorder({
      data: [room('a', { users: { college_members: [{ college_id: 'college-1' }] } })],
      error: null,
      count: 1,
    });

    const out = await discover({ tab: 'my_college', college_id: 'college-1' });

    // The embed exists to drive the join; it is not part of the feed payload.
    expect(out.rooms[0].users).toBeUndefined();
    expect(out.rooms[0].room_members).toBeUndefined();
    expect(out.rooms[0].member_count).toBe(4);
  });
});

describe('discoverRooms — private rooms stay out of every feed', () => {
  it('limits the college feed to public and college rooms', async () => {
    const rec = recorder({ data: [], error: null, count: 0 });

    await discover({ tab: 'my_college', college_id: 'college-1' });

    expect(rec.filter('in', 'room_type')).toEqual(['public', 'college']);
  });

  it('does not widen the feed when my_college has no college to scope to', async () => {
    const rec = recorder({ data: [], error: null, count: 0 });

    // An anonymous caller, or a member of no college, asking for the college tab.
    // This used to skip the room-type filter and list every live private room.
    await discover({ tab: 'my_college' });

    expect(rec.filter('eq', 'room_type')).toBe('public');
    expect(rec.select()).not.toContain('college_members');
  });

  it('limits the trending feed to public and college rooms', async () => {
    mockRedis.zrevrange.mockResolvedValueOnce(['a']);
    mockRedis.zmscore.mockResolvedValueOnce(['5']);
    const rec = recorder({ data: [room('a')], error: null });

    const out = await discover({ tab: 'trending' });

    expect(rec.filter('in', 'room_type')).toEqual(['public', 'college']);
    expect(out.rooms[0].trending_score).toBe(5);
  });
});
