/**
 * Challenge Yjs Handler — per-candidate documents + interviewer multiplexing.
 *
 * Each candidate's code lives in an isolated Y.Doc keyed by
 * `challenge:{roomNanoid}:{candidateDbUserId}`. The interviewer can open
 * read-only views into any candidate's doc (via the `candidate` query param).
 *
 * Simpler than the main room handler: no spectator delay, no contribution flow.
 * We use y-websocket's setupWSConnection for the relay core per doc.
 */
import type { IncomingMessage } from 'node:http';
import type { WebSocket } from 'ws';
import { setupWSConnection, docs as yDocs } from 'y-websocket/bin/utils';
import { supabase } from '../services/supabase.js';
import { verifyToken } from '../services/clerk.js';
import { logger } from '../lib/logger.js';

const challengeRooms = new Map<string, string>();

/**
 * Validate the challenge room and resolve the acting user.
 * Returns { room, userId } or an error.
 */
async function validateChallengeAccess(
  roomNanoid: string,
  token?: string,
): Promise<{ roomId: string; userId: string | null; role: string } | { error: string; code: number }> {
  try {
    const { data: room } = await supabase
      .from('rooms')
      .select('id, room_type, owner_id')
      .eq('nanoid', roomNanoid)
      .maybeSingle();

    if (!room || room.room_type !== 'challenge') {
      return { error: 'Not a challenge room', code: 4004 };
    }

    let userId: string | null = null;
    let role = 'spectator';

    if (token) {
      const payload = await verifyToken(token);
      if (payload?.sub) {
        const { data: user } = await supabase
          .from('users')
          .select('id')
          .eq('clerk_id', payload.sub)
          .single();

        if (user) {
          userId = user.id;
          const { data: member } = await supabase
            .from('room_members')
            .select('role')
            .eq('room_id', room.id)
            .eq('user_id', user.id)
            .maybeSingle();
          role = member?.role ?? 'spectator';
          // rooms.owner_id is the authority on who runs the interview. A
          // room_members row is written when the owner joins, but the owner can
          // open the interviewer view before that happens, and their membership
          // row could carry a stale role — so ownership is not inferred from it.
          if (room.owner_id === user.id) role = 'owner';
        }
      }
    }

    return { roomId: room.id, userId, role };
  } catch (err) {
    logger.error('Challenge access validation error', { error: (err as Error).message });
    return { error: 'Internal error', code: 5000 };
  }
}

/**
 * Determine the target Y.Doc key for a challenge connection.
 *
 * - A candidate connects without `candidateId` → their own doc.
 * - An interviewer connects with `candidateId={candidateDbUserId}` → that candidate's doc.
 * - An interviewer without candidateId → no dedicated doc (they just multiplex tabs).
 */
function resolveDocKey(roomNanoid: string, actingUserId: string | null, candidateId?: string): string | null {
  const target = candidateId ?? actingUserId;
  if (!target) return null;
  return `challenge:${roomNanoid}:${target}`;
}

/**
 * Handle a challenge WS connection.
 */
export async function handleChallengeConnection(
  ws: WebSocket,
  req: IncomingMessage,
  roomNanoid: string,
  token?: string,
  candidateId?: string,
): Promise<void> {
  try {
    const access = await validateChallengeAccess(roomNanoid, token);
    if ('error' in access) {
      ws.close(access.code, access.error);
      return;
    }

    const { roomId, userId, role } = access;

    // `candidateId` opens someone else's private challenge doc. Only the
    // interviewer may do that: without this check any participant or spectator
    // could pass another candidate's id and read — or edit — their answers live.
    if (candidateId && candidateId !== userId && role !== 'owner') {
      logger.warn('Rejected cross-candidate challenge doc access', {
        room: roomNanoid,
        userId,
        candidateId,
        role,
      });
      ws.close(4003, 'Forbidden');
      return;
    }

    const docKey = resolveDocKey(roomNanoid, userId, candidateId);

    // Interviewer with no candidate selected: keep connection open as a control channel
    if (!docKey) {
      ws.send(JSON.stringify({ type: 'challenge:ready', payload: { roomId } }));
      ws.on('close', () => {});
      return;
    }

    // Register room reference for cleanup
    if (!challengeRooms.has(docKey)) {
      challengeRooms.set(docKey, roomId);
    }

    // Relay via y-websocket, which creates the per-candidate WSSharedDoc under
    // `docKey` if it does not exist yet. Passing `docName` is essential: left to
    // default, y-websocket derives the name from req.url — `ws/challenge/{roomNanoid}`,
    // identical for every candidate in the room — collapsing them all onto one
    // shared document.
    setupWSConnection(ws, req, { docName: docKey, gc: true });

    logger.debug('Challenge Yjs connection established', {
      room: roomNanoid,
      docKey,
      candidateId,
      userId,
    });
  } catch (err) {
    logger.error('Challenge connection error', { error: (err as Error).message });
    ws.close(5000, 'Internal error');
  }
}

/**
 * Clean up challenge docs for a room when the challenge ends.
 */
export async function cleanupChallengeRoom(roomNanoid: string): Promise<void> {
  for (const [docKey, roomId] of [...challengeRooms.entries()]) {
    if (docKey.startsWith(`challenge:${roomNanoid}:`)) {
      const doc = yDocs.get(docKey);
      if (doc) doc.destroy();
      yDocs.delete(docKey);
      challengeRooms.delete(docKey);
      logger.debug('Cleaned up challenge doc', { docKey, roomId });
    }
  }
}