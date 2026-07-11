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
}));

vi.mock('../services/clerk.js', () => ({
  verifyToken: vi.fn().mockResolvedValue({ sub: 'clerk_user1', email: 'test@test.com' }),
}));

vi.mock('../services/redis.js', () => ({
  redis: {
    zincrby: vi.fn().mockResolvedValue('OK'),
    zrevrange: vi.fn().mockResolvedValue([]),
    zscore: vi.fn().mockResolvedValue(null),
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
});
