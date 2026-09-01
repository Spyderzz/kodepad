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
import { logger } from '../lib/logger.js';
import { SpectatorDelay } from './spectatorDelay.js';
import { setRoomState, deleteRoomState } from './roomState.js';
import type { RoomInfo } from './roomState.js';
import { initRecording, recordUpdate, flushRecordingBuffer, finalizeRecording } from '../services/recording.js';
import {
  getOrLoadCachedRoomAccess,
  getOrLoadCachedRoomMeta,
} from '../lib/cache.js';
import { resolveAuth } from './auth.js';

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

export interface RoomStateEntry {
  info: RoomInfo;
  yDoc: Y.Doc;
  spectatorDelay: SpectatorDelay | null;
  lastActive: number;
  isDirty: boolean;
  recordingDirty: boolean;
}

const roomStates = new Map<string, RoomStateEntry>();
const wsUsers = new Map<WebSocket, { roomNanoid: string; userId: string | null }>();

/**
 * Disconnect any active Yjs WebSocket connections for a user in a room (e.g. after ban).
 */
export function disconnectUserFromRoom(roomNanoid: string, userId: string): void {
  for (const [ws, info] of wsUsers.entries()) {
    if (info.roomNanoid === roomNanoid && info.userId === userId) {
      try {
        ws.close(4003, 'Banned from room');
      } catch {
        // Ignore socket close errors
      }
      wsUsers.delete(ws);
    }
  }
}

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
    // Check in-memory active room state first before cache or DB query
    const activeRoom = roomStates.get(roomNanoid);
    const roomPromise = activeRoom
      ? Promise.resolve({
          id: activeRoom.info.id,
          ownerId: activeRoom.info.owner_id,
          spectatorDelay: activeRoom.info.spectator_delay,
          isLive: true,
          closedAt: null,
        })
      : getOrLoadCachedRoomMeta(roomNanoid, async () => {
          const { data, error } = await supabase
            .from('rooms')
            .select('id, owner_id, spectator_delay, is_live, closed_at')
            .eq('nanoid', roomNanoid)
            .maybeSingle();

          if (error || !data) return undefined;
          return {
            id: data.id,
            ownerId: data.owner_id,
            spectatorDelay: data.spectator_delay,
            isLive: data.is_live,
            closedAt: data.closed_at,
          };
        });

    const [room, authUser] = await Promise.all([
      roomPromise,
      resolveAuth(token),
    ]);

    if (!room) {
      return { error: 'Room not found', code: 4004 };
    }

    if (!room.isLive || room.closedAt) {
      return { error: 'Room is closed', code: 4003 };
    }

    let isOwner = false;
    let isSpectator = true;

    if (authUser.userId) {
      if (authUser.userId === room.ownerId) {
        isOwner = true;
        isSpectator = false;
      } else {
        const access = await getOrLoadCachedRoomAccess(roomNanoid, authUser.userId, async () => {
          const { data, error } = await supabase
            .from('room_members')
            .select('role')
            .eq('room_id', room.id)
            .eq('user_id', authUser.userId)
            .maybeSingle();

          // A database error is not an authorization result, so do not cache it.
          if (error) return undefined;
          return { role: data?.role ?? null };
        });

        if (access?.role === 'banned') {
          return { error: 'You are banned from this room', code: 4003 };
        }
        isOwner = access?.role === 'owner';
        isSpectator = access?.role !== 'collaborator' && access?.role !== 'owner';
      }
    }

    const color = isSpectator ? SPECTATOR_COLOR : getUserColor(authUser.userId ?? roomNanoid);

    return {
      room: { id: room.id, owner_id: room.ownerId, spectator_delay: room.spectatorDelay },
      user: {
        dbUserId: authUser.userId,
        isOwner,
        isSpectator,
        username: authUser.username,
        color,
        avatarUrl: authUser.avatarUrl,
      },
    };
  } catch (err) {
    logger.error('Room access validation error', { error: (err as Error).message });
    return { error: 'Internal error', code: 5000 };
  }
}

// ─── Document Lifecycle ────────────────────────────────────────

const roomInitPromises = new Map<string, Promise<Y.Doc>>();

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
      // PostgREST hands BYTEA back as an Array of bytes; wrapping in Uint8Array
      // copies them into a usable update buffer.
      const restored = new Uint8Array(snapshot.ydoc_state as unknown as ArrayLike<number>);
      Y.applyUpdate(yDoc, restored);
      logger.info('Restored Yjs doc from snapshot', { room: roomNanoid });
    }
  } catch (err) {
    logger.warn('Failed to restore Yjs snapshot — starting fresh', {
      error: (err as Error).message,
      room: roomNanoid,
    });
  }

  const state: RoomStateEntry = {
    info: roomInfo,
    yDoc: yDoc as Y.Doc,
    spectatorDelay,
    lastActive: Date.now(),
    isDirty: false,
    recordingDirty: false,
  };

  // Subscribe to updates to feed the spectator delay buffer AND recording
  yDoc.on('update', (update: Uint8Array, origin: YjsUpdateOrigin) => {
    state.isDirty = true;
    state.recordingDirty = true;
    state.lastActive = Date.now();

    if (spectatorDelay) {
      spectatorDelay.addUpdate(update);
    }
    // Record update for session replay
    recordUpdate(roomInfo.id, update, origin).catch((err) => {
      logger.error('Failed to record update', { error: (err as Error).message });
    });
  });

  roomStates.set(roomNanoid, state);
  setRoomState(roomNanoid, { info: roomInfo, yDoc });

  // Initialize recording (starts Redis buffer)
  await initRecording(roomInfo.id, roomNanoid);

  logger.info('Created new Yjs room doc', { room: roomNanoid });
  return yDoc;
}

// ─── Master Staggered Snapshot & Recording Sweeper ─────────────
// Instead of 400 intervals, run 1 master tick every 10 seconds.
// It processes a small batch of rooms and yields via setImmediate.

let masterWorkerInterval: NodeJS.Timeout | null = null;

export function startMasterWorker(): void {
  if (masterWorkerInterval) return;

  masterWorkerInterval = setInterval(async () => {
    const rooms = Array.from(roomStates.entries());

    for (const [nanoid, state] of rooms) {
      // 1. Snapshot if dirty and room has been active
      if (state.isDirty) {
        state.isDirty = false;
        // Yield to event loop before synchronous encoding
        await new Promise((resolve) => setImmediate(resolve));
        try {
          await persistSnapshot(state.info.id, state.yDoc);
        } catch (err) {
          state.isDirty = true; // Retry on next cycle
          logger.warn('Snapshot persist failed', { room: nanoid, error: (err as Error).message });
        }
      }

      // 2. Recording flush if updates received
      if (state.recordingDirty) {
        state.recordingDirty = false;
        flushRecordingBuffer(state.info.id).catch((err) => {
          state.recordingDirty = true;
          logger.warn('Recording flush failed', { room: nanoid, error: (err as Error).message });
        });
      }
    }
  }, 10_000); // Check batch every 10 seconds (staggered & non-blocking)
}

export function stopMasterWorker(): void {
  if (masterWorkerInterval) {
    clearInterval(masterWorkerInterval);
    masterWorkerInterval = null;
  }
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

    wsUsers.set(ws, { roomNanoid, userId: user.dbUserId });
    ws.on('close', () => {
      wsUsers.delete(ws);
    });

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

  // Close all connected WebSockets on both live and delayed docs before destroying
  for (const docName of [liveDocName(roomNanoid), delayedDocName(roomNanoid)]) {
    const doc = yDocsMap.get(docName);
    if (doc && 'conns' in doc && doc.conns instanceof Map) {
      for (const [conn] of doc.conns) {
        try {
          conn.close(4003, 'Room closed');
        } catch {
          // Socket error
        }
      }
    }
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

async function runWithConcurrency<T>(tasks: (() => Promise<T>)[], concurrency: number): Promise<void> {
  const results: Promise<T>[] = [];
  const executing = new Set<Promise<T>>();

  for (const task of tasks) {
    const p = task().finally(() => executing.delete(p));
    results.push(p);
    executing.add(p);
    if (executing.size >= concurrency) {
      await Promise.race(executing);
    }
  }
  await Promise.allSettled(results);
}

/**
 * Persist every live room with bounded concurrency during graceful shutdown.
 */
export async function flushAllRooms(): Promise<void> {
  const rooms = [...roomStates.values()];
  if (rooms.length === 0) return;

  logger.info(`Starting graceful shutdown flush for ${rooms.length} rooms...`);

  // Stop master worker tick during shutdown
  stopMasterWorker();

  // 1. Pass 1: Persist all YDoc code states first (CRITICAL priority)
  const snapshotTasks = rooms.map((state) => () => persistSnapshot(state.info.id, state.yDoc));
  await runWithConcurrency(snapshotTasks, 20);

  // 2. Pass 2: Flush recording buffers to Spaces (Secondary priority)
  const recordingTasks = rooms.map((state) => () => flushRecordingBuffer(state.info.id));
  await runWithConcurrency(recordingTasks, 10);

  logger.info('Completed shutdown flush for all rooms');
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
