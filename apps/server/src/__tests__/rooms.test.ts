import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';

// ─── Mocks — vi.hoisted runs before vi.mock factories ───

const { mockSupabase } = vi.hoisted(() => ({
  mockSupabase: { from: vi.fn(), rpc: vi.fn() },
}));

vi.mock('../services/supabase.js', () => ({
  supabase: mockSupabase,
}));

vi.mock('../services/clerk.js', () => ({
  verifyToken: vi.fn().mockResolvedValue({ sub: 'clerk_user1', email: 'test@test.com' }),
}));

vi.mock('../lib/config.js', async () => ({
  config: (await import('./fixtures/config.js')).testConfig,
}));

// ─── Test App Setup ───────────────────────────────────────────

let app: express.Express;

beforeAll(async () => {
  app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  const { clerkAuth } = await import('../middleware/auth.js');
  app.use('/api/v1', clerkAuth);

  const { default: apiRoutes } = await import('../routes/index.js');
  app.use('/api/v1', apiRoutes);
});

beforeEach(() => {
  vi.clearAllMocks();
});

// ─── Sample Data ──────────────────────────────────────────────

const mockRoom = {
  id: 'r1',
  nanoid: 'abc123def456',
  title: 'Test Room',
  description: 'A test room',
  room_type: 'public' as const,
  language: 'python',
  tags: ['test'],
  is_live: true,
  owner_id: 'u1',
  spectator_delay: 7,
  created_at: '2026-01-01T00:00:00.000Z',
  closed_at: null,
};

/**
 * The room as the consolidated lookup reads it: the row itself plus the caller's
 * own `room_members` row, embedded by the join that replaced the room / user /
 * membership round trips each owner route used to make.
 */
function roomForCaller(role: string | null, userId: string = 'u1') {
  return { ...mockRoom, room_members: role ? [{ role, user_id: userId }] : [] };
}

function makeDb(results: Array<unknown>) {
  let index = 0;

  function next() {
    const r = results[index++];
    return Promise.resolve(r ?? { data: null, error: { message: 'unexpected DAW call' } });
  }

  // All methods return `this` (the chain). The chain has a `.then()` so that
  // awaiting a non-terminal call (e.g. `await .eq()`) resolves the next result.
  // Terminal calls (`.single()`, `.maybeSingle()`, `.upsert()`) consume a result explicitly.
  // This matches real supabase-js where PostgrestFilterBuilder is thenable.
  const chain = {
    select: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    upsert: vi.fn(() => next()),
    delete: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    neq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    or: vi.fn().mockReturnThis(),
    lt: vi.fn().mockReturnThis(),
    lte: vi.fn().mockReturnThis(),
    gt: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    range: vi.fn().mockReturnThis(),
    single: vi.fn(() => next()),
    maybeSingle: vi.fn(() => next()),
    then: (resolve: (v: unknown) => unknown) => resolve(next()),
  };

  mockSupabase.from.mockReturnValue(chain);
  mockSupabase.rpc.mockReturnValue(chain);
  return chain;
}

// ─── Tests ────────────────────────────────────────────────────

describe('Room System — HTTP Integration', () => {
  describe('Room CRUD', () => {
    it('POST /api/v1/rooms — creates room and auto-adds owner', async () => {
      makeDb([
        { data: { id: 'u1' }, error: null },
        { data: { ...mockRoom, nanoid: 'new123' }, error: null },
        { data: null, error: null },
      ]);

      const res = await request(app)
        .post('/api/v1/rooms')
        .set('Authorization', 'Bearer test_token')
        .send({ title: 'New Room', room_type: 'public', language: 'python' });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('nanoid');
    });

    it('POST /api/v1/rooms — rejects missing title', async () => {
      makeDb([{ data: { id: 'u1' }, error: null }]);

      const res = await request(app)
        .post('/api/v1/rooms')
        .set('Authorization', 'Bearer test_token')
        .send({ room_type: 'public' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION');
    });

    it('GET /api/v1/rooms — lists public live rooms', async () => {
      makeDb([{ data: [{ ...mockRoom, room_members: [{ count: 1 }] }], error: null }]);

      const res = await request(app).get('/api/v1/rooms');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
    });

    it('GET /api/v1/rooms/:nanoid — returns room with members', async () => {
      makeDb([
        {
          data: {
            ...mockRoom,
            room_members: [
              {
                id: 'm1',
                room_id: 'r1',
                user_id: 'u1',
                role: 'owner',
                joined_at: '2026-01-01T00:00:00.000Z',
                users: { id: 'u1', username: 'test', display_name: 'Test User', avatar_url: null },
              },
            ],
          },
          error: null,
        },
      ]);

      const res = await request(app).get('/api/v1/rooms/abc123def456');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.nanoid).toBe('abc123def456');
      expect(res.body.data.member_count).toBe(1);
    });

    it('GET /api/v1/rooms/nonexistent — 404', async () => {
      makeDb([{ data: null, error: null }]);

      const res = await request(app).get('/api/v1/rooms/nonexistent');
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });

    it('PATCH /api/v1/rooms/:nanoid — owner can update', async () => {
      makeDb([
        { data: roomForCaller('owner'), error: null },
        { data: { ...mockRoom, title: 'Updated' }, error: null },
      ]);

      const res = await request(app)
        .patch('/api/v1/rooms/abc123def456')
        .set('Authorization', 'Bearer test_token')
        .send({ title: 'Updated' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('DELETE /api/v1/rooms/:nanoid — soft-deletes', async () => {
      makeDb([
        { data: roomForCaller('owner'), error: null },
        { data: null, error: null },
      ]);

      const res = await request(app)
        .delete('/api/v1/rooms/abc123def456')
        .set('Authorization', 'Bearer test_token');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });
  });

  describe('Room Join/Leave', () => {
    it('POST :nanoid/join — anonymous public room', async () => {
      makeDb([{ data: mockRoom, error: null }]);

      const res = await request(app).post('/api/v1/rooms/abc123def456/join');
      expect(res.status).toBe(200);
      expect(res.body.data.anonymous).toBe(true);
    });

    it('POST :nanoid/join — anonymous private room requires auth', async () => {
      makeDb([{ data: { ...mockRoom, room_type: 'private' }, error: null }]);

      const res = await request(app).post('/api/v1/rooms/abc123def456/join');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('POST :nanoid/join — authenticated private room requires invite', async () => {
      makeDb([
        { data: { ...mockRoom, room_type: 'private', room_members: [] }, error: null },
        { data: { id: 'u_auth' }, error: null },
      ]);

      const res = await request(app)
        .post('/api/v1/rooms/abc123def456/join')
        .set('Authorization', 'Bearer test_token');

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('INVITE_REQUIRED');
    });

    it('POST :nanoid/join — rejects banned users', async () => {
      makeDb([
        { data: roomForCaller('banned', 'u_banned'), error: null },
      ]);

      const res = await request(app)
        .post('/api/v1/rooms/abc123def456/join')
        .set('Authorization', 'Bearer test_token');

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('BANNED');
    });

    it('POST :nanoid/leave — removes member', async () => {
      makeDb([
        { data: roomForCaller('collaborator'), error: null },
        { data: null, error: null },
      ]);

      const res = await request(app)
        .post('/api/v1/rooms/abc123def456/leave')
        .set('Authorization', 'Bearer test_token');

      expect(res.status).toBe(200);
      expect(res.body.data.message).toBe('Left room');
    });
  });

  describe('Role & Ban Management', () => {
    it('PATCH members/:userId — changes role', async () => {
      makeDb([
        { data: roomForCaller('owner'), error: null },
        { data: [{ id: 'm2' }], error: null },
      ]);

      const res = await request(app)
        .patch('/api/v1/rooms/abc123def456/members/u2')
        .set('Authorization', 'Bearer test_token')
        .send({ role: 'collaborator' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('DELETE members/:userId — kicks member', async () => {
      makeDb([
        { data: roomForCaller('owner'), error: null },
        { data: null, error: null },
      ]);

      const res = await request(app)
        .delete('/api/v1/rooms/abc123def456/members/u2')
        .set('Authorization', 'Bearer test_token');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.message).toBe('Member kicked');
    });

    it('DELETE members/:userId — cannot kick owner', async () => {
      makeDb([
        { data: roomForCaller('owner'), error: null },
      ]);

      const res = await request(app)
        .delete('/api/v1/rooms/abc123def456/members/u1')
        .set('Authorization', 'Bearer test_token');

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION');
    });

    it('POST members/:userId/ban — bans member and ejects', async () => {
      makeDb([
        { data: roomForCaller('owner'), error: null },
        { data: null, error: null },
      ]);

      const res = await request(app)
        .post('/api/v1/rooms/abc123def456/members/u2/ban')
        .set('Authorization', 'Bearer test_token');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.message).toBe('Member banned');
    });

    it('POST members/:userId/ban — cannot ban owner', async () => {
      makeDb([
        { data: roomForCaller('owner'), error: null },
      ]);

      const res = await request(app)
        .post('/api/v1/rooms/abc123def456/members/u1/ban')
        .set('Authorization', 'Bearer test_token');

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION');
    });

    it('POST members/:userId/unban — unbans member', async () => {
      makeDb([
        { data: roomForCaller('owner'), error: null },
        { data: null, error: null },
      ]);

      const res = await request(app)
        .post('/api/v1/rooms/abc123def456/members/u2/unban')
        .set('Authorization', 'Bearer test_token');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.message).toBe('Member unbanned');
    });
  });

  describe('Invites', () => {
    it('POST :nanoid/invites — creates invite link', async () => {
      makeDb([
        { data: roomForCaller('owner'), error: null },
        { data: { id: 'inv1', room_id: 'r1', code: 'abc123', created_by: 'u1', expires_at: new Date(Date.now() + 86400000).toISOString(), max_uses: 5, use_count: 0, revoked: false, created_at: '2026-01-01T00:00:00.000Z' }, error: null },
      ]);

      const res = await request(app)
        .post('/api/v1/rooms/abc123def456/invites')
        .set('Authorization', 'Bearer test_token')
        .send({ expires_in_days: 7, max_uses: 5 });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('code');
    });

    it('GET rooms/invites/:code — resolves valid invite', async () => {
      makeDb([
        { data: { id: 'inv1', room_id: 'r1', code: 'abc12345', created_by: 'u1', expires_at: new Date(Date.now() + 86400000).toISOString(), max_uses: 5, use_count: 2, revoked: false, created_at: '2026-01-01T00:00:00.000Z', rooms: { title: 'Test Room', nanoid: 'abc123def456' } }, error: null },
      ]);

      const res = await request(app).get('/api/v1/rooms/invites/abc12345');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.room_title).toBe('Test Room');
    });
  });

  describe('Line Locks', () => {
    it('GET :nanoid/locks — lists locks', async () => {
      makeDb([
        { data: mockRoom, error: null },
        { data: [], error: null },
      ]);

      const res = await request(app).get('/api/v1/rooms/abc123def456/locks');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('POST :nanoid/locks — creates lock', async () => {
      makeDb([
        { data: roomForCaller('owner'), error: null },
        { data: [], error: null },
        { data: { id: 'rm1', user_id: 'u2' }, error: null },
        { data: { id: 'lk1', room_id: 'r1', user_id: 'u2', start_line: 10, end_line: 20, lock_type: 'hard', created_at: '2026-01-01T00:00:00.000Z' }, error: null },
      ]);

      const res = await request(app)
        .post('/api/v1/rooms/abc123def456/locks')
        .set('Authorization', 'Bearer test_token')
        .send({ start_line: 10, end_line: 20, lock_type: 'hard', user_id: 'u2' });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
    });

    it('POST :nanoid/locks — rejects overlapping lock', async () => {
      makeDb([
        { data: roomForCaller('owner'), error: null },
        { data: [{ id: 'lk1', start_line: 10, end_line: 20 }], error: null },
      ]);

      const res = await request(app)
        .post('/api/v1/rooms/abc123def456/locks')
        .set('Authorization', 'Bearer test_token')
        .send({ start_line: 15, end_line: 25, lock_type: 'hard' });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('LOCK_OVERLAP');
    });

    it('POST :nanoid/locks — asks the database for overlapping locks only', async () => {
      const chain = makeDb([
        { data: roomForCaller('owner'), error: null },
        { data: [], error: null },
        { data: { id: 'lk1' }, error: null },
      ]);

      await request(app)
        .post('/api/v1/rooms/abc123def456/locks')
        .set('Authorization', 'Bearer test_token')
        .send({ start_line: 15, end_line: 25, lock_type: 'hard' });

      // Overlap is a conjunction. An `.or()` here matches nearly every lock in
      // the room, so the filter has to be pushed down as two bounds instead.
      expect(chain.or).not.toHaveBeenCalled();
      expect(chain.lte).toHaveBeenCalledWith('start_line', 25);
      expect(chain.gte).toHaveBeenCalledWith('end_line', 15);
    });

    it('DELETE :nanoid/locks/:lockId — removes lock', async () => {
      makeDb([
        { data: roomForCaller('owner'), error: null },
        { data: null, error: null },
      ]);

      const res = await request(app)
        .delete('/api/v1/rooms/abc123def456/locks/lk1')
        .set('Authorization', 'Bearer test_token');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });
  });

  describe('Chat Messages', () => {
    it('GET :nanoid/messages — returns chat history', async () => {
      makeDb([
        { data: mockRoom, error: null },
        { data: [{ id: 'msg1', room_id: 'r1', content: 'Hello', created_at: '2026-01-01T00:00:01Z', user_id: 'u1', users: { id: 'u1', username: 'test', display_name: 'Test', avatar_url: null }, message_reactions: [] }], error: null },
      ]);

      const res = await request(app).get('/api/v1/rooms/abc123def456/messages');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
    });
  });

  describe('Auth Enforcement', () => {
    it('POST /api/v1/rooms — 401 without auth', async () => {
      const res = await request(app).post('/api/v1/rooms').send({ title: 'Test' });
      expect(res.status).toBe(401);
    });

    it('PATCH /:nanoid — 403 for non-owner', async () => {
      const { verifyToken } = await import('../services/clerk.js');
      (vi.mocked(verifyToken)).mockResolvedValueOnce({
        sub: 'clerk_other',
        email: 'other@test.com',
        __raw: '{}',
        iss: 'https://test.clerk.accounts.dev',
        sid: 'sess_1',
        nbf: 0,
        iat: 0,
        exp: 9999999999,
        aud: 'test',
      });

      makeDb([
        { data: roomForCaller('spectator', 'u_other'), error: null },
      ]);

      const res = await request(app)
        .patch('/api/v1/rooms/abc123def456')
        .set('Authorization', 'Bearer test_token')
        .send({ title: 'Hacked Title' });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });
  });
});

// ─── Query consolidation ──────────────────────────────────────
/**
 * Owner-only routes used to verify a request with three sequential queries: the
 * room by nanoid, the caller's `users.id`, then their `room_members` row. Each
 * waited on the one before it, and two of the three asked what a single join
 * already answers. These pin the join, and pin that the paths which still need a
 * second query are the ones that are being refused anyway.
 */
describe('Room System — verification queries', () => {
  /** The tables touched, in order, by the request just made. */
  function tablesRead(): string[] {
    return mockSupabase.from.mock.calls.map((c) => String(c[0]));
  }

  it('verifies an owner with one query, then runs the action', async () => {
    const chain = makeDb([
      { data: roomForCaller('owner'), error: null },
      { data: { ...mockRoom, title: 'Updated' }, error: null },
    ]);

    const res = await request(app)
      .patch('/api/v1/rooms/abc123def456')
      .set('Authorization', 'Bearer test_token')
      .send({ title: 'Updated' });

    expect(res.status).toBe(200);
    // Was ['rooms', 'users', 'room_members', 'rooms'].
    expect(tablesRead()).toEqual(['rooms', 'rooms']);
    expect(chain.select).toHaveBeenCalledWith(
      expect.stringContaining('room_members(role, user_id, users!inner(clerk_id))'),
    );
  });

  it('narrows the embedded roster to the caller', async () => {
    const chain = makeDb([
      { data: roomForCaller('owner'), error: null },
      { data: mockRoom, error: null },
    ]);

    await request(app)
      .patch('/api/v1/rooms/abc123def456')
      .set('Authorization', 'Bearer test_token')
      .send({ title: 'Updated' });

    // Without this the embed would carry every member of the room, and the role
    // read off the front of it would be whoever joined first.
    expect(chain.eq).toHaveBeenCalledWith('room_members.users.clerk_id', 'clerk_user1');
    expect(chain.eq).toHaveBeenCalledWith('nanoid', 'abc123def456');
  });

  it('keeps the join out of the room it hands back', async () => {
    makeDb([
      { data: roomForCaller('owner'), error: null },
      { data: null, error: null },
    ]);

    const res = await request(app)
      .delete('/api/v1/rooms/abc123def456')
      .set('Authorization', 'Bearer test_token');

    expect(res.status).toBe(200);
    // The embed exists to answer "may this caller act"; it is not part of any
    // response body, and handlers spread the room straight into one.
    expect(JSON.stringify(res.body)).not.toContain('room_members');
  });

  it('refuses a member who is not the owner without a third query', async () => {
    makeDb([{ data: roomForCaller('spectator'), error: null }]);

    const res = await request(app)
      .patch('/api/v1/rooms/abc123def456')
      .set('Authorization', 'Bearer test_token')
      .send({ title: 'Hacked' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    // The role rode along with the room, so nothing else had to be asked.
    expect(tablesRead()).toEqual(['rooms']);
  });

  it('still tells an unsynced account apart from a non-member', async () => {
    makeDb([
      { data: roomForCaller(null), error: null },
      { data: null, error: null },
    ]);

    const res = await request(app)
      .patch('/api/v1/rooms/abc123def456')
      .set('Authorization', 'Bearer test_token')
      .send({ title: 'Updated' });

    // An empty embed is both "never joined" and "no `users` row at all", and the
    // two answer differently — so this one path buys the answer with a query.
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('USER_NOT_FOUND');
    expect(tablesRead()).toEqual(['rooms', 'users']);
  });

  it('refuses a synced non-member with FORBIDDEN, not NOT_FOUND', async () => {
    makeDb([
      { data: roomForCaller(null), error: null },
      { data: { id: 'u_stranger' }, error: null },
    ]);

    const res = await request(app)
      .patch('/api/v1/rooms/abc123def456')
      .set('Authorization', 'Bearer test_token')
      .send({ title: 'Updated' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('answers a missing room without asking who the caller is', async () => {
    makeDb([{ data: null, error: null }]);

    const res = await request(app)
      .patch('/api/v1/rooms/nope12345678')
      .set('Authorization', 'Bearer test_token')
      .send({ title: 'Updated' });

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(tablesRead()).toEqual(['rooms']);
  });

  it('reads a joining member once, room and role together', async () => {
    makeDb([{ data: roomForCaller('collaborator'), error: null }]);

    const res = await request(app)
      .post('/api/v1/rooms/abc123def456/join')
      .set('Authorization', 'Bearer test_token');

    expect(res.status).toBe(200);
    expect(res.body.data.already_member).toBe(true);
    // Was ['rooms', 'users', 'room_members'].
    expect(tablesRead()).toEqual(['rooms']);
  });

  it('removes a member with one lookup instead of two', async () => {
    makeDb([
      { data: roomForCaller('collaborator'), error: null },
      { data: null, error: null },
    ]);

    const res = await request(app)
      .post('/api/v1/rooms/abc123def456/leave')
      .set('Authorization', 'Bearer test_token');

    expect(res.status).toBe(200);
    // Was ['users', 'rooms', 'room_members'].
    expect(tablesRead()).toEqual(['rooms', 'room_members']);
  });
});
