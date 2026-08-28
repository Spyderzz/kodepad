/**
 * Yjs Document Relay Handler
 *
 * Manages Yjs document instances per room and handles WebSocket connections
 * for real-time collaborative editing. Uses y-websocket's setupWSConnection
 * for the core relay with awareness, and extends it with Kodepad-specific
 * features: room authorization, spectator delay, and periodic snapshots.
 */
import type { IncomingMessage } from 'node:http';
import type { WebSocket } from 'ws';
import * as Y from 'yjs';
import { setupWSConnection, getYDoc, docs as yDocs } from 'y-websocket/bin/utils';
import type { WSSharedDoc } from 'y-websocket/bin/utils';
import type { AwarenessUser, YjsUpdateOrigin } from '@kodepad/shared';

const yDocsMap = yDocs as Map<string, WSSharedDoc | Y.Doc>;

/**
 * Names under which a room's docs are registered in y-websocket's `docs` map.
 *
 * These MUST be the names passed to `setupWSConnection`. If they diverge,
 * y-websocket falls back to deriving the name from the request URL and silently
 * serves a second, empty document — clients sync against it while snapshots,
 * recording, and idle-cleanup all observe the untouched original.
 */
export function liveDocName(roomNanoid: string): string {
  return roomNanoid;
}

export function delayedDocName(roomNanoid: string): string {
  return `${roomNanoid}:delayed`;
}

import { supabase } from '../services/supabase.js';
import { verifyToken } from '../services/clerk.js';
import { logger } from '../lib/logger.js';
import { SpectatorDelay } from './spectatorDelay.js';
import { setRoomState, deleteRoomState } from './roomState.js';
import type { RoomInfo } from './roomState.js';
import { initRecording, recordUpdate, flushRecordingBuffer, finalizeRecording } from '../services/recording.js';

// ─── Types ──────────────────────────────────────────────────────

interface UserInfo {
  dbUserId: string | null;
  isOwner: boolean;
  isSpectator: boolean;
  username: string;
  color: string;
  avatarUrl: string;
}

// ─── Room State ─────────────────────────────────────────────────

const roomStates = new Map<string, {
  info: RoomInfo;
  yDoc: Y.Doc;
  spectatorDelay: SpectatorDelay | null;
  snapshotInterval: ReturnType<typeof setInterval> | null;
  flushInterval: ReturnType<typeof setInterval> | null;
  lastActive: number;
}>();

const COLOR_PALETTE = [
  '#7c3aed', '#2563eb', '#059669', '#d97706',
  '#dc2626', '#0891b2', '#7c2d12', '#4f46e5',
  '#be123c', '#0d9488', '#9333ea', '#ca8a04',
];

const SPECTATOR_COLOR = '#6b7280'; // Gray for spectator cursors

// ─── Helpers ────────────────────────────────────────────────────

function hashUserId(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = ((hash << 5) - hash) + id.charCodeAt(i);
    hash |= 0; // Convert to 32-bit integer
  }
  return Math.abs(hash);
}

function getUserColor(userId: string): string {
  return COLOR_PALETTE[hashUserId(userId) % COLOR_PALETTE.length];
}

/**
 * Validate that a room exists and is accessible.
 * Returns room info or null if invalid.
 */
async function validateRoomAccess(
  roomNanoid: string,
  token?: string,
): Promise<{ room: RoomInfo; user: UserInfo } | { error: string; code: number }> {
  try {
    // Fetch room
    const { data: room, error: roomError } = await supabase
      .from('rooms')
      .select('id, owner_id, spectator_delay, is_live, closed_at')
      .eq('nanoid', roomNanoid)
      .maybeSingle();

    if (roomError || !room) {
      return { error: 'Room not found', code: 4004 };
    }

    if (!room.is_live || room.closed_at) {
      return { error: 'Room is closed', code: 4003 };
    }

    // Resolve user
    let dbUserId: string | null = null;
    let isOwner = false;
    let isSpectator = true;
    let username = 'Anonymous';
    let avatarUrl = '';

    if (token) {
      const payload = await verifyToken(token);
      if (payload && payload.sub) {
        const { data: userData } = await supabase
          .from('users')
          .select('id, username, display_name, avatar_url')
          .eq('clerk_id', payload.sub)
          .single();

        if (userData) {
          dbUserId = userData.id;
          username = userData.display_name ?? userData.username ?? 'User';
          avatarUrl = userData.avatar_url ?? '';

          // Get role in this room
          const { data: member } = await supabase
            .from('room_members')
            .select('role')
            .eq('room_id', room.id)
            .eq('user_id', dbUserId)
            .maybeSingle();

          if (member) {
            if (member.role === 'banned') {
              return { error: 'You are banned from this room', code: 4003 };
            }
            isOwner = member.role === 'owner';
            isSpectator = member.role === 'spectator';
          }
        }
      }
    }

    const color = isSpectator ? SPECTATOR_COLOR : getUserColor(dbUserId ?? roomNanoid);

    return {
      room: { id: room.id, owner_id: room.owner_id, spectator_delay: room.spectator_delay },
      user: { dbUserId, isOwner, isSpectator, username, color, avatarUrl },
    };
  } catch (err) {
    logger.error('Room access validation error', { error: (err as Error).message });
    return { error: 'Internal error', code: 5000 };
  }
}

/**
 * Get or create the Yjs document state for a room.
 *
 * Concurrent first-connections are coalesced onto one init promise: the awaited
 * snapshot restore below would otherwise let two connections each build their
 * own snapshot interval and recording buffer for the same room.
 */
const roomInitPromises = new Map<string, Promise<Y.Doc>>();

/**
 * How often buffered recording updates are turned into a Spaces segment.
 *
 * Every tick with any traffic is one S3 PUT plus one `recording_segments` row,
 * so the interval sets the floor on storage cost for an active room: at 5s that
 * was 720 objects an hour per room, almost all of them a few kilobytes. Updates
 * wait in Redis in the meantime, and both room teardown and process shutdown
 * flush before dropping the doc, so a longer interval costs replay granularity
 * (a scrub resolves to the nearest segment) rather than recorded data.
 */
const RECORDING_FLUSH_MS = 45_000;

async function getOrCreateRoomDoc(roomNanoid: string, roomInfo: RoomInfo): Promise<Y.Doc> {
  const existing = roomStates.get(roomNanoid);
  if (existing) return existing.yDoc;

  const inflight = roomInitPromises.get(roomNanoid);
  if (inflight) return inflight;

  const init = initRoomDoc(roomNanoid, roomInfo).finally(() => {
    roomInitPromises.delete(roomNanoid);
  });
  roomInitPromises.set(roomNanoid, init);
  return init;
}

/**
 * Write a room's current doc state to Supabase.
 *
 * The doc itself lives in this process; Supabase holds only the last snapshot.
 * Anything edited since that snapshot exists nowhere else, which is why both the
 * periodic tick and every teardown path go through here.
 */
async function persistSnapshot(roomId: string, yDoc: Y.Doc): Promise<void> {
  const update = Y.encodeStateAsUpdate(yDoc);
  // `onConflict` names the unique constraint added in migration 013. Without it
  // PostgREST has no conflict target and every write inserts another full copy
  // of the document, which is what made this table grow a row a minute per room.
  const { error } = await supabase.from('room_snapshots').upsert(
    {
      room_id: roomId,
      ydoc_state: Buffer.from(update),
      created_at: new Date().toISOString(),
    },
    { onConflict: 'room_id' },
  );
  if (error) throw new Error(error.message);
}

async function initRoomDoc(roomNanoid: string, roomInfo: RoomInfo): Promise<Y.Doc> {
  // Obtain the doc through y-websocket so it is a WSSharedDoc registered under
  // liveDocName() — the same object setupWSConnection will resolve for clients.
  const yDoc = getYDoc(liveDocName(roomNanoid), true);

  // Spectators sync against a separate shared doc that the delay buffer feeds.
  const spectatorDelay = roomInfo.spectator_delay > 0
    ? new SpectatorDelay(
        roomInfo.spectator_delay * 1000,
        getYDoc(delayedDocName(roomNanoid), true),
      )
    : null;

  // Restore from the latest Supabase snapshot before any client syncs.
  try {
    // One row per room since migration 013. The ordering is kept so this still
    // resolves to the newest snapshot against a database that predates it.
    const { data: snapshot, error } = await supabase
      .from('room_snapshots')
      .select('ydoc_state')
      .eq('room_id', roomInfo.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      logger.warn('Error fetching Yjs snapshot for restore', { error: error.message, room: roomNanoid });
    } else if (snapshot?.ydoc_state) {
      const restored = new Uint8Array((snapshot.ydoc_state as unknown as number[]));
      Y.applyUpdate(yDoc, restored);
      logger.info('Restored Yjs doc from snapshot', { room: roomNanoid });
    }
  } catch (err) {
    logger.warn('Failed to restore Yjs snapshot — starting fresh', {
      error: (err as Error).message,
      room: roomNanoid,
    });
  }

  // Periodic snapshot to Supabase (every 60s)
  const snapshotInterval = setInterval(() => {
    persistSnapshot(roomInfo.id, yDoc).catch((err) => {
      logger.warn('Failed to persist Yjs snapshot', {
        error: (err as Error).message,
        room_id: roomInfo.id,
      });
    });
  }, 60_000);

  // Subscribe to updates to feed the spectator delay buffer AND recording
  yDoc.on('update', (update: Uint8Array, origin: YjsUpdateOrigin) => {
    if (spectatorDelay) {
      spectatorDelay.addUpdate(update);
    }
    // Record update for session replay
    recordUpdate(roomInfo.id, update, origin).catch((err) => {
      logger.error('Failed to record update', { error: (err as Error).message });
    });
  });

  const state = {
    info: roomInfo,
    yDoc: yDoc as Y.Doc,
    spectatorDelay,
    snapshotInterval,
    flushInterval: null as ReturnType<typeof setInterval> | null,
    lastActive: Date.now(),
  };
  roomStates.set(roomNanoid, state);
  setRoomState(roomNanoid, { info: roomInfo, yDoc });

  // Initialize recording (starts Redis buffer, sets up flush interval)
  await initRecording(roomInfo.id, roomNanoid);
  state.flushInterval = setInterval(() => {
    // A rejected flush leaves the batch staged in Redis for the next tick, but
    // an uncaught rejection here would take the process down with it.
    flushRecordingBuffer(roomInfo.id).catch((err) => {
      logger.warn('Failed to flush recording buffer', {
        error: (err as Error).message,
        room_id: roomInfo.id,
      });
    });
  }, RECORDING_FLUSH_MS);

  logger.info('Created new Yjs room doc', { room: roomNanoid });
  return yDoc;
}

/**
 * Handle a WebSocket connection for Yjs sync.
 */
export function handleYjsConnection(
  ws: WebSocket,
  req: IncomingMessage,
  roomNanoid: string,
  token?: string,
  _anonymous?: boolean,
): void {
  // Validate asynchronously, then set up Yjs connection
  validateRoomAccess(roomNanoid, token).then(async (result) => {
    if ('error' in result) {
      logger.warn('WS connection rejected', { room: roomNanoid, reason: result.error });
      ws.close(result.code, result.error);
      return;
    }

    const { room, user } = result;
    // Ensures both docs are registered and the snapshot is restored before sync.
    await getOrCreateRoomDoc(roomNanoid, room);

    // Mark this room as active — used by the idle-cleanup sweeper
    const activeState = roomStates.get(roomNanoid);
    if (activeState) {
      activeState.lastActive = Date.now();
    }

    // Attach user info for awareness
    const awarenessUserInfo: AwarenessUser = {
      name: user.username,
      color: user.color,
      avatar_url: user.avatarUrl,
      is_owner: user.isOwner,
      is_spectator: user.isSpectator,
      user_id: user.dbUserId,
    };

    // Determine which document this connection syncs against. Both are already
    // registered in y-websocket's docs map by initRoomDoc().
    const useDelayed = user.isSpectator
      && room.spectator_delay > 0
      && roomStates.get(roomNanoid)?.spectatorDelay != null;

    const docName = useDelayed
      ? delayedDocName(roomNanoid)
      : liveDocName(roomNanoid);

    // Store user info on the request for setupWSConnection to use
    (req as unknown as Record<string, unknown>)._kodepadUser = awarenessUserInfo;

    const conn = ws as unknown as Parameters<typeof setupWSConnection>[0];

    // docName is required: without it setupWSConnection derives the name from
    // req.url ('ws/room/<nanoid>') and would bind clients to a second, empty doc.
    setupWSConnection(conn, req, { docName, gc: true });

    // Note: setupWSConnection reads awareness from the connection and broadcasts it.
    // Our awareness state gets set client-side. The server relays it to other clients.

    logger.debug('WS connection established', {
      room: roomNanoid,
      doc: docName,
      user: user.username,
      isSpectator: user.isSpectator,
      hasDelay: useDelayed,
    });
  }).catch((err) => {
    logger.error('WS connection handler error', { error: (err as Error).message });
    ws.close(5000, 'Internal error');
  });
}

/**
 * Clean up room state when a room is closed.
 */
export async function cleanupRoom(roomNanoid: string): Promise<void> {
  const state = roomStates.get(roomNanoid);
  if (!state) return;

  if (state.snapshotInterval) {
    clearInterval(state.snapshotInterval);
  }
  if (state.flushInterval) {
    clearInterval(state.flushInterval);
  }

  // Finalize recording (flushes buffer and cleans up)
  await finalizeRecording(state.info.id);

  // Persist final snapshot. Awaited: the doc is destroyed a few lines down, and
  // an idle sweep that returns before the write lands drops the last edits.
  try {
    await persistSnapshot(state.info.id, state.yDoc);
  } catch (err) {
    logger.warn('Failed to persist final snapshot', {
      error: (err as Error).message,
      room: roomNanoid,
    });
  }

  state.spectatorDelay?.destroy();
  state.yDoc.destroy();
  yDocs.delete(liveDocName(roomNanoid));
  yDocs.delete(delayedDocName(roomNanoid));
  roomStates.delete(roomNanoid);
  deleteRoomState(roomNanoid);

  logger.info('Cleaned up room state', { room: roomNanoid });
}

// ─── Shutdown flush ────────────────────────────────────────────

/**
 * Persist every live room, for use on the way out of the process.
 *
 * A deploy sends SIGTERM whenever it likes, which is on average thirty seconds
 * into a sixty-second snapshot cycle — so without this, every restart silently
 * discarded up to a minute of everyone's edits, and the room came back showing
 * older code than the people in it had just written.
 *
 * Rooms are independent, so they are written concurrently: a shutdown has a
 * deadline, and doing this serially would spend it on latency. Intervals are
 * cleared first so a tick cannot fire mid-flush, and `allSettled` keeps one
 * unreachable room from abandoning the rest.
 */
export async function flushAllRooms(): Promise<void> {
  const rooms = [...roomStates.values()];
  if (rooms.length === 0) return;

  for (const state of rooms) {
    if (state.snapshotInterval) clearInterval(state.snapshotInterval);
    if (state.flushInterval) clearInterval(state.flushInterval);
    state.snapshotInterval = null;
    state.flushInterval = null;
  }

  const results = await Promise.allSettled(rooms.map(async (state) => {
    // Recorded updates sit in a Redis list until a flush turns them into a
    // segment, so they are written before the snapshot.
    await flushRecordingBuffer(state.info.id);
    await persistSnapshot(state.info.id, state.yDoc);
  }));

  const failures = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
  for (const failure of failures) {
    logger.error('Failed to flush room during shutdown', {
      error: failure.reason instanceof Error ? failure.reason.message : String(failure.reason),
    });
  }

  logger.info('Flushed live rooms before shutdown', {
    rooms: rooms.length,
    failed: failures.length,
  });
}

// ─── Idle room cleanup ─────────────────────────────────────────
// Guard against abandoned rooms holding interval timers + memory.
// If no WebSocket connection references a room's doc for ROOM_IDLE_MS,
// tear down its in-memory state (recording buffer is already flushed,
// and a fresh doc is restored from the last Supabase snapshot on re-entry).

const ROOM_IDLE_MS = 60 * 60 * 1000; // 1 hour without any connection

export function startIdleCleanup(): ReturnType<typeof setInterval> {
  const interval = setInterval(() => {
    const now = Date.now();
    for (const [nanoid, state] of roomStates.entries()) {
      // connectedClients is tracked by y-websocket in docs' WSSharedDoc.conns (Map<WebSocket, Set<number>>).
      // Count both the live and delayed docs — a room with only spectators is still in use.
      const hasClients = [liveDocName(nanoid), delayedDocName(nanoid)].some((name) => {
        const doc = yDocsMap.get(name);
        return doc !== undefined
          && 'conns' in doc
          && doc.conns instanceof Map
          && doc.conns.size > 0;
      });

      if (!state.lastActive) state.lastActive = now;
      if (!hasClients && now - state.lastActive > ROOM_IDLE_MS) {
        cleanupRoom(nanoid).catch(() => {});
      }
    }
  }, 60 * 60 * 1000).unref();
  return interval;
}

// Export for testing / external cleanup
export { roomStates, validateRoomAccess };
