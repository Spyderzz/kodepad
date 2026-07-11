/**
 * Contribution Flow Tests
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import * as Y from 'yjs';

// ─── Mocks ──────────────────────────────────────────────────────

const mockSupabase = { from: vi.fn() };

vi.mock('../services/supabase.js', () => ({ supabase: mockSupabase }));
vi.mock('../services/redis.js', () => ({
  redis: {
    set: vi.fn().mockResolvedValue('OK'),
    get: vi.fn().mockResolvedValue(null),
    del: vi.fn().mockResolvedValue(1),
    ttl: vi.fn().mockResolvedValue(1800),
  },
}));
vi.mock('../services/clerk.js', () => ({
  verifyToken: vi.fn().mockResolvedValue({ sub: 'clerk_test', email: 'test@test.com' }),
}));
vi.mock('../lib/config.js', () => ({
  config: {
    clerk: { secret_key: 'test', publishable_key: 'test', webhook_secret: 'test' },
    supabase: { url: 'https://test.supabase.co', anon_key: 'test', service_role_key: 'test' },
    redis: { url: 'redis://localhost:6379' },
    judge0: { url: 'http://localhost:2358', auth_token: 'test', rate_limit_per_min: 10, timeout: 30000 },
    groq: { api_key: 'test', model: 'test', rate_limit_per_min: 20 },
  },
}));
vi.mock('../ws/roomState.js', () => ({
  getRoomState: vi.fn(),
}));

function mockChain(results: Array<unknown>) {
  let index = 0;
  return vi.fn(() => ({
    select: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    delete: vi.fn().mockReturnThis(),
    upsert: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    neq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    single: vi.fn(() => Promise.resolve(results[index++] ?? { data: null, error: { message: 'unexpected' } })),
    maybeSingle: vi.fn(() => Promise.resolve(results[index++] ?? { data: null, error: null })),
    then: vi.fn((resolve: (v: unknown) => unknown) => resolve(results[index++] ?? { data: null, error: null })),
  }));
}

// ─── Tests ────────────────────────────────────────────────────

describe('Contribution Flow — Service Logic', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('createRequest inserts pending request into Supabase', async () => {
    const mockRequest = {
      id: 'req1',
      room_id: 'r1',
      requester_id: 'u_spec',
      status: 'pending',
      message: 'I want to fix the bug in sort()',
      created_at: '2026-01-01T00:00:00Z',
      expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      decided_at: null,
      decided_by: null,
      merged_at: null,
    };

    mockSupabase.from = mockChain([
      { data: mockRequest, error: null },
    ]);

    const { createRequest } = await import('../services/contributions.js');
    const result = await createRequest('r1', 'u_spec', 'I want to fix the bug in sort()');

    expect(result.status).toBe('pending');
    expect(result.requester_id).toBe('u_spec');
    expect(result.message).toContain('bug');
  });

  it('createRequest throws on DB error', async () => {
    mockSupabase.from = mockChain([
      { data: null, error: { message: 'DB error' } },
    ]);

    const { createRequest } = await import('../services/contributions.js');
    await expect(createRequest('r1', 'u_spec', '')).rejects.toThrow('Failed to create contribution request');
  });

  it('checkAutoPromotion increments count and promotes at threshold', async () => {
    let counter = 0;

    function buildChain() {
      const chain = {
        select: vi.fn().mockReturnThis(),
        insert: vi.fn().mockReturnThis(),
        update: vi.fn().mockReturnThis(),
        upsert: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        single: vi.fn().mockResolvedValue({ data: null, error: null }),
        then: vi.fn((resolve: (v: unknown) => unknown) => resolve({ data: null, error: null })),
      };
      return chain;
    }

    mockSupabase.from = vi.fn(() => {
      counter++;
      const chain = buildChain();

      if (counter === 1) {
        // select existing stats
        chain.maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
      } else if (counter === 2) {
        // upsert
        chain.upsert = vi.fn().mockReturnThis();
        chain.then = vi.fn((resolve: (v: unknown) => unknown) => resolve({ data: null, error: null }));
      } else if (counter === 3) {
        // get room threshold
        chain.single = vi.fn().mockResolvedValue({ data: { contribution_threshold: 1 }, error: null });
      } else if (counter === 4) {
        // promote to collaborator — update().eq().eq() chain
        chain.update = vi.fn().mockReturnThis();
        chain.then = vi.fn((resolve: (v: unknown) => unknown) => resolve({ data: null, error: null }));
      }

      return chain;
    });

    const { checkAutoPromotion } = await import('../services/contributions.js');
    const promoted = await checkAutoPromotion('r1', 'u_spec', 'test-room');

    expect(promoted).toBe(true);
  });

  it('mergeRequest applies shadow delta to main YDoc', async () => {
    // Setup: create a main YDoc with some content
    const mainYDoc = new Y.Doc();
    mainYDoc.getText('code').insert(0, 'function hello() {\n  \n}');

    mockSupabase.from = mockChain([
      { data: { id: 'req1', room_id: 'r1', requester_id: 'u_spec', status: 'approved', created_at: '2026-01-01T00:00:00Z', expires_at: new Date(Date.now() + 300000).toISOString(), decided_at: null, decided_by: null, merged_at: null }, error: null },
      { data: { id: 'req1', status: 'merged', merged_at: new Date().toISOString() }, error: null },
    ]);

    // Mock getRoomState to return the main YDoc
    const { getRoomState } = await import('../ws/roomState.js');
    (vi.mocked(getRoomState)).mockReturnValue({ info: { id: 'r1', owner_id: 'u1', spectator_delay: 0 }, yDoc: mainYDoc });

    const { mergeRequest } = await import('../services/contributions.js');
    const result = await mergeRequest('req1', 'test-room');

    expect(result.status).toBe('merged');
  });

  it('rejectRequest sets status to rejected', async () => {
    mockSupabase.from = mockChain([
      { data: { id: 'req1', room_id: 'r1', requester_id: 'u_spec', status: 'rejected', decided_at: new Date().toISOString(), decided_by: 'u_owner', message: '', expires_at: '', created_at: '', merged_at: null, shadow_redis_key: null }, error: null },
    ]);

    const { rejectRequest } = await import('../services/contributions.js');
    const result = await rejectRequest('req1', 'u_owner');

    expect(result.status).toBe('rejected');
  });

  it('approveRequest creates shadow doc in Redis', async () => {
    const mainYDoc = new Y.Doc();
    mainYDoc.getText('code').insert(0, 'const x = 1;');

    mockSupabase.from = mockChain([
      { data: { id: 'req1', room_id: 'r1', requester_id: 'u_spec', status: 'pending', created_at: '2026-01-01T00:00:00Z', expires_at: new Date(Date.now() + 300000).toISOString(), shadow_redis_key: null, message: '', decided_at: null, decided_by: null, merged_at: null }, error: null },
      { data: { id: 'req1', room_id: 'r1', requester_id: 'u_spec', status: 'approved', decided_at: new Date().toISOString(), decided_by: 'u_owner', shadow_redis_key: 'shadow:test-room:req1' }, error: null },
    ]);

    const { getRoomState } = await import('../ws/roomState.js');
    (vi.mocked(getRoomState)).mockReturnValue({ info: { id: 'r1', owner_id: 'u1', spectator_delay: 0 }, yDoc: mainYDoc });

    const { approveRequest } = await import('../services/contributions.js');
    const result = await approveRequest('req1', 'test-room', 'u_owner');

    expect(result.status).toBe('approved');
  });
});
