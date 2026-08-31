/**
 * AI-report access-control tests.
 *
 * One report request used to read `rooms` twice and `users` and `room_members`
 * once each, in four sequential round trips -- the room by nanoid, then, inside
 * the access check, the caller's id, the *same* room again for its `owner_id`,
 * and finally the membership row. These pin the join that replaced them: the
 * common case decides from one query, and the answers it gives are the answers
 * the four queries gave.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';

const { mockSupabase, mockGetSessionReport, mockGeneratePdf } = vi.hoisted(() => ({
  mockSupabase: { from: vi.fn() },
  mockGetSessionReport: vi.fn(),
  mockGeneratePdf: vi.fn(),
}));

vi.mock('../services/supabase.js', () => ({ supabase: mockSupabase }));
vi.mock('../services/clerk.js', () => ({
  verifyToken: vi.fn().mockResolvedValue({ sub: 'clerk_user1', email: 'test@test.com' }),
}));
vi.mock('../services/aiUsage.js', () => ({
  getSessionReport: mockGetSessionReport,
  generateAiReportPdf: mockGeneratePdf,
}));
vi.mock('../lib/config.js', async () => ({
  config: (await import('./fixtures/config.js')).testConfig,
}));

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
  mockGetSessionReport.mockResolvedValue({ room_id: 'r1', total_tokens: 10, entries: [] });
  mockGeneratePdf.mockResolvedValue(new Uint8Array([37, 80, 68, 70]));
});

/** A queue of results, handed out in order to whatever the handler asks. */
function makeDb(results: Array<unknown>) {
  let index = 0;
  const next = () =>
    Promise.resolve(results[index++] ?? { data: null, error: { message: 'unexpected call' } });

  const chain: Record<string, unknown> = {
    single: vi.fn(() => next()),
    maybeSingle: vi.fn(() => next()),
    then: (resolve: (v: unknown) => unknown) => resolve(next()),
  };
  for (const method of ['select', 'eq', 'is', 'in', 'order', 'limit'] as const) {
    chain[method] = vi.fn(() => chain);
  }

  mockSupabase.from.mockReturnValue(chain);
  return chain as { select: ReturnType<typeof vi.fn>; eq: ReturnType<typeof vi.fn> };
}

/** The tables touched, in order, by the request just made. */
function tablesRead(): string[] {
  return mockSupabase.from.mock.calls.map((c) => String(c[0]));
}

const ROOM = { id: 'r1', nanoid: 'abc123def456', title: 'Test Room', owner_id: 'u1' };

/** The room as the consolidated lookup reads it, with the caller's own row. */
function roomForCaller(role: string | null, userId: string = 'u1') {
  return { ...ROOM, room_members: role ? [{ role, user_id: userId }] : [] };
}

function get(query: string = '') {
  return request(app)
    .get(`/api/v1/rooms/abc123def456/ai-report${query}`)
    .set('Authorization', 'Bearer test_token');
}

describe('GET /rooms/:nanoid/ai-report — verification queries', () => {
  it('lets an owner through on one query', async () => {
    const chain = makeDb([{ data: roomForCaller('owner'), error: null }]);

    const res = await get();

    expect(res.status).toBe(200);
    expect(res.body.data.room_id).toBe('r1');
    // Was ['rooms', 'users', 'rooms', 'room_members'].
    expect(tablesRead()).toEqual(['rooms']);
    expect(chain.select).toHaveBeenCalledWith(
      expect.stringContaining('room_members(role, user_id, users!inner(clerk_id))'),
    );
    expect(chain.eq).toHaveBeenCalledWith('room_members.users.clerk_id', 'clerk_user1');
  });

  it('lets a collaborator through', async () => {
    makeDb([{ data: roomForCaller('collaborator', 'u2'), error: null }]);

    const res = await get();

    expect(res.status).toBe(200);
    expect(tablesRead()).toEqual(['rooms']);
  });

  it('refuses a spectator', async () => {
    makeDb([{ data: roomForCaller('spectator', 'u2'), error: null }]);

    const res = await get();

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(tablesRead()).toEqual(['rooms']);
  });

  it('still admits an owner who never joined their own room', async () => {
    makeDb([
      { data: roomForCaller(null), error: null },
      { data: { id: 'u1' }, error: null },
    ]);

    const res = await get();

    // Owning a room and being listed in it are separate facts, so a missing
    // membership row is the one case that buys the caller's id with a query.
    expect(res.status).toBe(200);
    expect(tablesRead()).toEqual(['rooms', 'users']);
  });

  it('refuses a stranger who is neither owner nor member', async () => {
    makeDb([
      { data: roomForCaller(null), error: null },
      { data: { id: 'u_stranger' }, error: null },
    ]);

    const res = await get();

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(tablesRead()).toEqual(['rooms', 'users']);
  });

  it('answers a missing room without asking who the caller is', async () => {
    makeDb([{ data: null, error: null }]);

    const res = await get();

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(tablesRead()).toEqual(['rooms']);
  });

  it('reads the room once for a PDF download too', async () => {
    makeDb([{ data: roomForCaller('owner'), error: null }]);

    const res = await get('?format=pdf');

    expect(res.status).toBe(200);
    expect(tablesRead()).toEqual(['rooms']);
  });
});
