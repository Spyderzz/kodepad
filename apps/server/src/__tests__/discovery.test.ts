/**
 * Room Discovery Tests
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';

const { mockSupabase } = vi.hoisted(() => ({
  mockSupabase: { from: vi.fn() },
}));

vi.mock('../services/supabase.js', () => ({
  supabase: mockSupabase,
  // Unset SUPABASE_READ_URL means reads land on the primary, so both names are the
  // same client here — exactly as in a deployment with no replica.
  supabaseRead: mockSupabase,
}));

vi.mock('../services/clerk.js', () => ({
  verifyToken: vi.fn().mockResolvedValue({ sub: 'clerk_user1', email: 'test@test.com' }),
}));

vi.mock('../services/redis.js', () => ({
  redis: {
    zincrby: vi.fn().mockResolvedValue('OK'),
    zrevrange: vi.fn().mockResolvedValue([]),
    zscore: vi.fn().mockResolvedValue(null),
    zmscore: vi.fn().mockResolvedValue([]),
    expire: vi.fn().mockResolvedValue(1),
  },
}));

function buildChain(resolvedValue?: unknown) {
  const chain = {
    select: vi.fn(() => chain),
    insert: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    or: vi.fn(() => chain),
    is: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    range: vi.fn(() => chain),
    single: vi.fn(() => Promise.resolve(resolvedValue ?? { data: null, error: null })),
    maybeSingle: vi.fn(() => Promise.resolve(resolvedValue ?? { data: null, error: null })),
    then: vi.fn((resolve: (v: unknown) => unknown) => resolve(resolvedValue ?? { data: null, error: null })),
  };
  return chain;
}

let app: express.Express;

beforeAll(async () => {
  app = express();
  app.use(express.json());

  const { clerkAuth } = await import('../middleware/auth.js');
  app.use('/api/v1', clerkAuth);

  const { default: apiRoutes } = await import('../routes/index.js');
  app.use('/api/v1', apiRoutes);
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Room Discovery', () => {
  it('GET /api/v1/rooms/discover returns room list', async () => {
    const mockChain = buildChain();
    mockChain.range = vi.fn().mockResolvedValue({ data: [], error: null, count: 0 });
    mockSupabase.from = vi.fn(() => mockChain);

    const res = await request(app).get('/api/v1/rooms/discover');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data)).toBe(true);
  });

  it('GET /api/v1/rooms/discover/languages returns language list', async () => {
    mockSupabase.from = vi.fn(() => buildChain());
    const mockChain = buildChain();
    // Override .then to return empty array
    mockChain.then = vi.fn((resolve: (v: unknown) => unknown) => resolve({ data: [{ language: 'python' }, { language: 'javascript' }], error: null }));
    // Simulate the actual supabase query chain
    const chain = {
      select: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      is: vi.fn(() => chain),
      then: vi.fn((resolve: (v: unknown) => unknown) => resolve({ data: [{ language: 'python' }, { language: 'javascript' }], error: null })),
    };
    mockSupabase.from = vi.fn(() => chain);

    const res = await request(app).get('/api/v1/rooms/discover/languages');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it('recordActivity increments Redis score', async () => {
    const { redis } = await import('../services/redis.js');
    const { recordActivity } = await import('../services/discovery.js');

    await recordActivity('room1', 1);
    expect(vi.mocked(redis.zincrby)).toHaveBeenCalledWith('room:trending', 1, 'room1');
  });

  it('GET /api/v1/rooms/discover accepts language filter', async () => {
    const mockChain = {
      select: vi.fn(() => mockChain),
      eq: vi.fn(() => mockChain),
      is: vi.fn(() => mockChain),
      or: vi.fn(() => mockChain),
      order: vi.fn(() => mockChain),
      range: vi.fn(() => mockChain),
      then: vi.fn((resolve: (v: unknown) => unknown) => resolve({ data: [], error: null })),
    };
    mockSupabase.from = vi.fn(() => mockChain);

    const res = await request(app).get('/api/v1/rooms/discover?language=python');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it('GET /api/v1/rooms/discover accepts search query', async () => {
    const mockChain = {
      select: vi.fn(() => mockChain),
      eq: vi.fn(() => mockChain),
      is: vi.fn(() => mockChain),
      or: vi.fn(() => mockChain),
      order: vi.fn(() => mockChain),
      range: vi.fn(() => mockChain),
      then: vi.fn((resolve: (v: unknown) => unknown) => resolve({ data: [], error: null })),
    };
    mockSupabase.from = vi.fn(() => mockChain);

    const res = await request(app).get('/api/v1/rooms/discover?q=react');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  // ─── Search term sanitization ─────────────────────────────────
  // `or=(...)` is a grammar, so anything interpolated into it has to be stripped
  // of the characters that grammar reserves.

  describe('sanitizeSearchTerm', () => {
    const cases: [string, string, string][] = [
      ['plain text through untouched', 'react hooks', 'react hooks'],
      ['a dot becomes a single-char wildcard', 'node.js', 'node_js'],
      ['condition separators neutralized', 'a,room_type.eq.private', 'a_room_type_eq_private'],
      ['group parens neutralized', 'a)or(id.neq.0', 'a_or_id_neq_0'],
      ['LIKE wildcards neutralized', '%_%', '___'],
      ['PostgREST star wildcard neutralized', '*', '_'],
      ['quote and backslash neutralized', 'a"b\\c', 'a_b_c'],
      ['apostrophes preserved', "O'Reilly", "O'Reilly"],
      ['control characters flattened', 'a\nb', 'a b'],
    ];

    it.each(cases)('%s', async (_label, input, expected) => {
      const { sanitizeSearchTerm } = await import('../services/discovery.js');
      expect(sanitizeSearchTerm(input)).toBe(expected);
    });

    it('rejects non-string input', async () => {
      const { sanitizeSearchTerm } = await import('../services/discovery.js');
      // `?q=a&q=b` gives an array, `?q[x]=1` an object.
      expect(sanitizeSearchTerm(['a', 'b'])).toBeNull();
      expect(sanitizeSearchTerm({ x: '1' })).toBeNull();
      expect(sanitizeSearchTerm(undefined)).toBeNull();
    });

    it('rejects a blank term', async () => {
      const { sanitizeSearchTerm } = await import('../services/discovery.js');
      expect(sanitizeSearchTerm('   ')).toBeNull();
    });

    it('caps the term length', async () => {
      const { sanitizeSearchTerm } = await import('../services/discovery.js');
      expect(sanitizeSearchTerm('x'.repeat(500))).toHaveLength(80);
    });
  });

  it('does not let a search term forge filter conditions', async () => {
    const mockChain = {
      select: vi.fn(() => mockChain),
      eq: vi.fn(() => mockChain),
      is: vi.fn(() => mockChain),
      or: vi.fn((_filter: string) => mockChain),
      order: vi.fn(() => mockChain),
      range: vi.fn(() => mockChain),
      then: vi.fn((resolve: (v: unknown) => unknown) => resolve({ data: [], error: null })),
    };
    mockSupabase.from = vi.fn(() => mockChain);

    const injection = 'x,room_type.eq.private,title.ilike.';
    const res = await request(app).get(
      `/api/v1/rooms/discover?q=${encodeURIComponent(injection)}`,
    );

    expect(res.status).toBe(200);
    const filter = mockChain.or.mock.calls[0]?.[0];
    // Exactly two conditions, both ilike, both on the columns we chose.
    expect(filter).toBe('title.ilike.%x_room_type_eq_private_title_ilike_%,description.ilike.%x_room_type_eq_private_title_ilike_%');
  });
});
