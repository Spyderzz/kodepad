/**
 * WebSocket access cache tests.
 *
 * A reconnect storm must share the in-flight auth, room, and membership
 * lookups for a given token and room instead of reproducing every request.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockSupabase, mockVerifyToken } = vi.hoisted(() => ({
  mockSupabase: { from: vi.fn() },
  mockVerifyToken: vi.fn(),
}));

let memberRole = 'collaborator';

vi.mock('../services/supabase.js', () => ({ supabase: mockSupabase }));
vi.mock('../services/clerk.js', () => ({ verifyToken: mockVerifyToken }));
vi.mock('../services/recording.js', () => ({
  initRecording: vi.fn().mockResolvedValue(undefined),
  recordUpdate: vi.fn().mockResolvedValue(undefined),
  flushRecordingBuffer: vi.fn().mockResolvedValue(undefined),
  finalizeRecording: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('y-websocket/bin/utils', async () => {
  const { Y } = await import('../lib/yjs.js');
  return {
    setupWSConnection: vi.fn(),
    getYDoc: vi.fn(() => new Y.Doc()),
    docs: new Map(),
  };
});

function row(data: unknown) {
  const chain: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'order', 'limit']) {
    chain[method] = vi.fn(() => chain);
  }
  chain.single = vi.fn().mockResolvedValue({ data, error: null });
  chain.maybeSingle = vi.fn().mockResolvedValue({ data, error: null });
  return chain;
}

function configureAccessQueries(): void {
  mockSupabase.from.mockImplementation((table: string) => {
    if (table === 'rooms') {
      return row({
        id: 'room-uuid',
        owner_id: 'owner-uuid',
        spectator_delay: 7,
        is_live: true,
        closed_at: null,
      });
    }
    if (table === 'users') {
      return row({
        id: 'member-uuid',
        username: 'member',
        display_name: 'Member',
        avatar_url: 'https://example.com/member.png',
      });
    }
    if (table === 'room_members') {
      return row({ role: memberRole });
    }
    throw new Error(`Unexpected table: ${table}`);
  });
}

describe('WebSocket access cache', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    memberRole = 'collaborator';
    mockVerifyToken.mockResolvedValue({ sub: 'clerk-member' });
    configureAccessQueries();
  });

  it('coalesces concurrent auth resolution for the same token', async () => {
    const { resolveAuth } = await import('../ws/auth.js');

    const users = await Promise.all(Array.from({ length: 20 }, () => resolveAuth('valid-token')));

    expect(users).toEqual(Array.from({ length: 20 }, () => ({
      userId: 'member-uuid',
      username: 'Member',
      avatarUrl: 'https://example.com/member.png',
    })));
    expect(mockVerifyToken).toHaveBeenCalledTimes(1);
    expect(mockSupabase.from).toHaveBeenCalledTimes(1);
    expect(mockSupabase.from).toHaveBeenCalledWith('users');
  });

  it('coalesces concurrent room validation and preserves collaborator access', async () => {
    const { validateRoomAccess } = await import('../ws/yjsHandler.js');

    const results = await Promise.all(
      Array.from({ length: 20 }, () => validateRoomAccess('room-1', 'valid-token')),
    );

    for (const result of results) {
      expect(result).toEqual({
        room: {
          id: 'room-uuid',
          owner_id: 'owner-uuid',
          spectator_delay: 7,
        },
        user: {
          dbUserId: 'member-uuid',
          isOwner: false,
          isSpectator: false,
          username: 'Member',
          color: expect.any(String),
          avatarUrl: 'https://example.com/member.png',
        },
      });
    }

    expect(mockVerifyToken).toHaveBeenCalledTimes(1);
    expect(mockSupabase.from.mock.calls.map(([table]) => table)).toEqual([
      'rooms',
      'users',
      'room_members',
    ]);
  });

  it('drops a cached membership decision when the room is invalidated', async () => {
    const { validateRoomAccess } = await import('../ws/yjsHandler.js');
    const { invalidateCachedRoom } = await import('../lib/cache.js');

    await expect(validateRoomAccess('room-1', 'valid-token')).resolves.toMatchObject({
      user: { isSpectator: false },
    });

    memberRole = 'banned';
    await expect(validateRoomAccess('room-1', 'valid-token')).resolves.toMatchObject({
      user: { isSpectator: false },
    });

    invalidateCachedRoom('room-1');
    await expect(validateRoomAccess('room-1', 'valid-token')).resolves.toEqual({
      error: 'You are banned from this room',
      code: 4003,
    });
  });
});
