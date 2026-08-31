/**
 * Challenge WebSocket authorization tests.
 *
 * The `candidate` query param selects whose private challenge document the
 * socket attaches to, so it is the room's isolation boundary: only the
 * interviewer (rooms.owner_id) may point it at somebody else.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { IncomingMessage } from 'node:http';

const { mockSupabase, mockVerifyToken, mockSetupWSConnection } = vi.hoisted(() => ({
  mockSupabase: { from: vi.fn() },
  mockVerifyToken: vi.fn(),
  mockSetupWSConnection: vi.fn(),
}));

vi.mock('../services/supabase.js', () => ({ supabase: mockSupabase }));
vi.mock('../services/clerk.js', () => ({ verifyToken: mockVerifyToken }));
vi.mock('y-websocket/bin/utils', () => ({
  setupWSConnection: mockSetupWSConnection,
  docs: new Map(),
}));

const OWNER = 'owner-uuid';
const CANDIDATE_A = 'candidate-a-uuid';
const CANDIDATE_B = 'candidate-b-uuid';

/** Resolve a table read to a fixed row, whatever filters get chained onto it. */
function row(data: unknown) {
  const chain: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'in', 'or', 'order', 'limit']) {
    chain[method] = vi.fn(() => chain);
  }
  chain.single = vi.fn(() => Promise.resolve({ data, error: null }));
  chain.maybeSingle = vi.fn(() => Promise.resolve({ data, error: null }));
  return chain;
}

/**
 * @param actingClerkId  who is holding the socket, or null for an anonymous one
 * @param memberRole     their room_members role, or null when they have no row
 */
function stubDb(actingDbUserId: string | null, memberRole: string | null) {
  mockVerifyToken.mockResolvedValue(actingDbUserId ? { sub: 'clerk_' + actingDbUserId } : null);
  mockSupabase.from.mockImplementation((table: string) => {
    if (table === 'rooms') {
      return row({ id: 'room-db-id', room_type: 'challenge', owner_id: OWNER });
    }
    if (table === 'users') {
      return row(actingDbUserId ? { id: actingDbUserId } : null);
    }
    if (table === 'room_members') {
      return row(memberRole ? { role: memberRole } : null);
    }
    return row(null);
  });
}

function fakeSocket() {
  return {
    close: vi.fn(),
    send: vi.fn(),
    on: vi.fn(),
  };
}

const req = { url: '/ws/challenge/room1' } as IncomingMessage;

async function connect(ws: unknown, candidateId?: string) {
  const { handleChallengeConnection } = await import('../ws/challengeHandler.js');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await handleChallengeConnection(ws as any, req, 'room1', 'token', candidateId);
}

/** The Y.Doc the socket was actually attached to, or null if it was rejected. */
function attachedDocName(): string | null {
  if (mockSetupWSConnection.mock.calls.length === 0) return null;
  return mockSetupWSConnection.mock.calls[0][2].docName as string;
}

describe('challenge WS authorization', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lets a candidate open their own document', async () => {
    stubDb(CANDIDATE_A, 'collaborator');
    const ws = fakeSocket();

    await connect(ws);

    expect(ws.close).not.toHaveBeenCalled();
    expect(attachedDocName()).toBe(`challenge:room1:${CANDIDATE_A}`);
  });

  it('rejects a candidate reaching for another candidate document', async () => {
    stubDb(CANDIDATE_A, 'collaborator');
    const ws = fakeSocket();

    await connect(ws, CANDIDATE_B);

    expect(ws.close).toHaveBeenCalledWith(4003, 'Forbidden');
    expect(mockSetupWSConnection).not.toHaveBeenCalled();
  });

  it('rejects a spectator reaching for a candidate document', async () => {
    stubDb('spectator-uuid', 'spectator');
    const ws = fakeSocket();

    await connect(ws, CANDIDATE_A);

    expect(ws.close).toHaveBeenCalledWith(4003, 'Forbidden');
    expect(mockSetupWSConnection).not.toHaveBeenCalled();
  });

  it('rejects an unauthenticated socket reaching for a candidate document', async () => {
    stubDb(null, null);
    const ws = fakeSocket();

    await connect(ws, CANDIDATE_A);

    expect(ws.close).toHaveBeenCalledWith(4003, 'Forbidden');
    expect(mockSetupWSConnection).not.toHaveBeenCalled();
  });

  it('lets the room owner open a candidate document', async () => {
    stubDb(OWNER, 'owner');
    const ws = fakeSocket();

    await connect(ws, CANDIDATE_A);

    expect(ws.close).not.toHaveBeenCalled();
    expect(attachedDocName()).toBe(`challenge:room1:${CANDIDATE_A}`);
  });

  it('treats the owner as interviewer even without a room_members row', async () => {
    stubDb(OWNER, null);
    const ws = fakeSocket();

    await connect(ws, CANDIDATE_A);

    expect(ws.close).not.toHaveBeenCalled();
    expect(attachedDocName()).toBe(`challenge:room1:${CANDIDATE_A}`);
  });

  it('ignores a stale membership role for the room owner', async () => {
    stubDb(OWNER, 'spectator');
    const ws = fakeSocket();

    await connect(ws, CANDIDATE_A);

    expect(ws.close).not.toHaveBeenCalled();
    expect(attachedDocName()).toBe(`challenge:room1:${CANDIDATE_A}`);
  });

  it('refuses non-challenge rooms', async () => {
    mockVerifyToken.mockResolvedValue({ sub: 'clerk_x' });
    mockSupabase.from.mockImplementation((table: string) =>
      table === 'rooms' ? row({ id: 'room-db-id', room_type: 'standard', owner_id: OWNER }) : row(null),
    );
    const ws = fakeSocket();

    await connect(ws);

    expect(ws.close).toHaveBeenCalledWith(4004, 'Not a challenge room');
    expect(mockSetupWSConnection).not.toHaveBeenCalled();
  });
});
