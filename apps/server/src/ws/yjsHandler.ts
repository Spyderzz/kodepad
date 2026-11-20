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
import * as decoding from 'lib0/decoding';
import { Y } from '../lib/yjs.js';
import { setupWSConnection, getYDoc, docs as yDocs } from 'y-websocket/bin/utils';
import type { WSSharedDoc } from 'y-websocket/bin/utils';
import type { AwarenessUser, YjsUpdateOrigin } from '@kodepad/shared';

const yDocsMap = yDocs as Map<string, WSSharedDoc | Y.Doc>;

// ─── Rate Limiting ──────────────────────────────────────────────
// Per-socket rate limiting for Yjs binary sync messages (updates, awareness).
// Mitigates CRDT flooding / DoS from a single connection.
// 150 messages per 10 seconds is generous for real typing (a keystroke fires
// 1-2 updates) while throttling an attacker to ~15 msg/s.
// Optimized with rolling counter buckets to eliminate per-keystroke array allocations.

const YJS_MSG_LIMIT = 150;
const YJS_MSG_WINDOW_MS = 10_000;

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const yjsRateLimits = new Map<WebSocket, RateLimitBucket>();

function isYjsRateLimited(ws: WebSocket): boolean {
  const now = Date.now();
  let bucket = yjsRateLimits.get(ws);

  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 1, resetAt: now + YJS_MSG_WINDOW_MS };
    yjsRateLimits.set(ws, bucket);
    return false;
  }

  bucket.count++;
  return bucket.count > YJS_MSG_LIMIT;
}

// Periodic cleanup of stale rate limiter entries
setInterval(() => {
  const now = Date.now();
  for (const [ws, bucket] of yjsRateLimits) {
    if (now >= bucket.resetAt) {
      yjsRateLimits.delete(ws);
    }
  }
}, YJS_MSG_WINDOW_MS).unref();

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
  invalidateCachedRoomAccess,
} from '../lib/cache.js';
import { resolveAuth } from './auth.js';
import { ejectChatUser } from './chatHandler.js';

// ─── Active WebSocket Connections Registry ───────────────────────

/** Map of `${roomNanoid}:${userId}` -> Set<WebSocket> for active Yjs connections. */
const activeYjsConnections = new Map<string, Set<WebSocket>>();

export function ejectUserFromRoomLocal(roomNanoid: string, userId: string): void {
  // Invalidate process-local access cache immediately
  invalidateCachedRoomAccess(roomNanoid, userId);

  // Eject Yjs WebSockets
  const key = `${roomNanoid}:${userId}`;
  const connections = activeYjsConnections.get(key);
  if (connections) {
    for (const ws of connections) {
      try {
        ws.close(4003, 'Kicked or banned from room');
      } catch {
        // Ignore close errors
      }
    }
    activeYjsConnections.delete(key);
  }

  // Eject Chat WebSockets
  ejectChatUser(roomNanoid, userId);

  logger.info('Ejected user from room locally', { room: roomNanoid, userId });
}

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
  info: RoomInfo & { room_type?: string };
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
 *
 * Exported for the WebSocket admission tests; consumed by
 * `handleYjsConnection` to gate connections before sync begins.
 */
export async function validateRoomAccess(
  roomNanoid: string,
  token?: string,
): Promise<{ room: RoomInfo; user: UserInfo } | { error: string; code: number }> {
  try {
    const activeRoom = roomStates.get(roomNanoid);
    const roomPromise = activeRoom
      ? Promise.resolve({
          id: activeRoom.info.id,
          ownerId: activeRoom.info.owner_id,
          roomType: activeRoom.info.room_type ?? 'public',
          spectatorDelay: activeRoom.info.spectator_delay,
          isLive: true,
          closedAt: null,
        })
      : getOrLoadCachedRoomMeta(roomNanoid, async () => {
          const { data, error } = await supabase
            .from('rooms')
            .select('id, owner_id, room_type, spectator_delay, is_live, closed_at')
            .eq('nanoid', roomNanoid)
            .maybeSingle();

          if (error || !data) return undefined;
          return {
            id: data.id,
            ownerId: data.owner_id,
            roomType: data.room_type ?? 'public',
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

    // Security Gate for Private & College rooms: Non-authenticated / Anonymous users are forbidden from socket access
    if ((room.roomType === 'private' || room.roomType === 'college') && !authUser.userId) {
      return { error: 'Authentication required for this room', code: 4003 };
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

        // Security Gate for Private / College rooms: User MUST be an existing member in room_members
        if ((room.roomType === 'private' || room.roomType === 'college') && !access?.role) {
          return { error: 'You must join this room before connecting', code: 4003 };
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

export function parseSnapshotBytes(ydocState: unknown): Uint8Array | null {
  if (!ydocState) return null;

  if (typeof ydocState === 'string') {
    if (ydocState.startsWith('\\x')) {
      const hex = ydocState.slice(2);
      const rawBuf = Buffer.from(hex, 'hex');
      try {
        const parsed = JSON.parse(rawBuf.toString('utf8'));
        if (parsed?.type === 'Buffer' && Array.isArray(parsed.data)) {
          return new Uint8Array(parsed.data);
        }
      } catch {
        // Raw binary buffer in hex
        return new Uint8Array(rawBuf);
      }
      return new Uint8Array(rawBuf);
    }
    try {
      return new Uint8Array(Buffer.from(ydocState, 'hex'));
    } catch {
      return null;
    }
  }

  if (Buffer.isBuffer(ydocState)) {
    return new Uint8Array(ydocState);
  }

  if (typeof ydocState === 'object') {
    const obj = ydocState as Record<string, unknown>;
    if (Array.isArray(obj.data)) {
      return new Uint8Array(obj.data as number[]);
    }
    if (Array.isArray(ydocState)) {
      return new Uint8Array(ydocState as number[]);
    }
  }

  return null;
}

async function persistSnapshot(roomId: string, yDoc: Y.Doc): Promise<void> {
  const update = Y.encodeStateAsUpdate(yDoc);
  const hex = '\\x' + Buffer.from(update).toString('hex');
  const { error } = await supabase.from('room_snapshots').upsert(
    {
      room_id: roomId,
      ydoc_state: hex,
      created_at: new Date().toISOString(),
    },
    { onConflict: 'room_id' },
  );
  if (error) throw new Error(error.message);
}

async function initRoomDoc(roomNanoid: string, roomInfo: RoomInfo): Promise<Y.Doc> {
  const yDoc = getYDoc(liveDocName(roomNanoid), true);

  const spectatorDelay = roomInfo.spectator_delay > 0
    ? new SpectatorDelay(
        roomInfo.spectator_delay * 1000,
        getYDoc(delayedDocName(roomNanoid), true),
      )
    : null;

  // Relay live-doc awareness updates to the delayed doc so spectators in a
  // delayed room see collaborators' cursors/selections through the same delay
  // window as the code. Without this, the delayed doc's awareness instance
  // would only hold spectators connected to it, never collaborators on the
  // live doc.
  if (spectatorDelay) {
    const liveDoc = yDoc as WSSharedDoc;
    const delayedDoc = getYDoc(delayedDocName(roomNanoid)) as WSSharedDoc;
    if (liveDoc.awareness && delayedDoc.awareness) {
      spectatorDelay.attachAwarenessRelay(liveDoc.awareness, delayedDoc.awareness);
    }
  }

  try {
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
      const restored = parseSnapshotBytes(snapshot.ydoc_state);
      if (restored && restored.length > 0) {
        Y.applyUpdate(yDoc, restored);
        if (spectatorDelay) {
          Y.applyUpdate(spectatorDelay.getDelayedDoc(), restored);
        }
        logger.info('Restored Yjs doc from snapshot', { room: roomNanoid, bytes: restored.length });
      }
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

  yDoc.on('update', (update: Uint8Array, origin: YjsUpdateOrigin) => {
    state.isDirty = true;
    state.recordingDirty = true;
    state.lastActive = Date.now();

    if (spectatorDelay) {
      spectatorDelay.addUpdate(update);
    }
    recordUpdate(roomInfo.id, update, origin).catch((err) => {
      logger.error('Failed to record update', { error: (err as Error).message });
    });
  });

  roomStates.set(roomNanoid, state);
  setRoomState(roomNanoid, { info: roomInfo, yDoc });

  await initRecording(roomInfo.id, roomNanoid);

  logger.info('Created new Yjs room doc', { room: roomNanoid });
  return yDoc;
}

// ─── Master Sweeper ──────────────────────────────────────────────

let masterWorkerInterval: NodeJS.Timeout | null = null;

export function startMasterWorker(): void {
  if (masterWorkerInterval) return;

  masterWorkerInterval = setInterval(async () => {
    const rooms = Array.from(roomStates.entries());

    for (const [nanoid, state] of rooms) {
      if (state.isDirty) {
        state.isDirty = false;
        await new Promise((resolve) => setImmediate(resolve));
        try {
          await persistSnapshot(state.info.id, state.yDoc);
        } catch (err) {
          state.isDirty = true;
          logger.warn('Snapshot persist failed', { room: nanoid, error: (err as Error).message });
        }
      }

      if (state.recordingDirty) {
        state.recordingDirty = false;
        flushRecordingBuffer(state.info.id).catch((err) => {
          state.recordingDirty = true;
          logger.warn('Recording flush failed', { room: nanoid, error: (err as Error).message });
        });
      }
    }
  }, 10_000);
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
  validateRoomAccess(roomNanoid, token).then(async (result) => {
    if ('error' in result) {
      logger.warn('WS connection rejected', { room: roomNanoid, reason: result.error });
      ws.close(result.code, result.error);
      return;
    }

    const { room, user } = result;
    await getOrCreateRoomDoc(roomNanoid, room);

    const activeState = roomStates.get(roomNanoid);
    if (activeState) {
      activeState.lastActive = Date.now();
    }

    // Register active user WebSocket if authenticated
    if (user.dbUserId) {
      const connKey = `${roomNanoid}:${user.dbUserId}`;
      let conns = activeYjsConnections.get(connKey);
      if (!conns) {
        conns = new Set();
        activeYjsConnections.set(connKey, conns);
      }
      conns.add(ws);

      ws.on('close', () => {
        const currentConns = activeYjsConnections.get(connKey);
        if (currentConns) {
          currentConns.delete(ws);
          if (currentConns.size === 0) activeYjsConnections.delete(connKey);
        }
      });
    }

    const awarenessUserInfo: AwarenessUser = {
      name: user.username,
      color: user.color,
      avatar_url: user.avatarUrl,
      is_owner: user.isOwner,
      is_spectator: user.isSpectator,
      user_id: user.dbUserId,
    };

    const useDelayed = user.isSpectator
      && room.spectator_delay > 0
      && roomStates.get(roomNanoid)?.spectatorDelay != null;

    const docName = useDelayed
      ? delayedDocName(roomNanoid)
      : liveDocName(roomNanoid);

    (req as unknown as Record<string, unknown>)._kodepadUser = awarenessUserInfo;

    wsUsers.set(ws, { roomNanoid, userId: user.dbUserId });
    ws.on('close', () => {
      wsUsers.delete(ws);
      yjsRateLimits.delete(ws);

      // If room is dirty and has 0 active sockets, persist snapshot immediately
      const activeRoom = roomStates.get(roomNanoid);
      if (activeRoom?.isDirty) {
        const doc = yDocsMap.get(liveDocName(roomNanoid));
        const numConns = (doc && 'conns' in doc && doc.conns instanceof Map) ? doc.conns.size : 0;
        if (numConns <= 1) {
          persistSnapshot(activeRoom.info.id, activeRoom.yDoc).catch((err) => {
            logger.warn('Immediate snapshot on disconnect failed', { room: roomNanoid, error: (err as Error).message });
          });
        }
      }
    });

    const conn = ws as unknown as Parameters<typeof setupWSConnection>[0];

    setupWSConnection(conn, req, { docName, gc: true });

    // Rate-limit incoming binary messages (Yjs sync updates + awareness) to
    // prevent CRDT flooding / DoS from a single connection. Intercept the
    // message listeners that setupWSConnection just registered.
    const origMessageListeners = conn.rawListeners('message');
    if (origMessageListeners.length > 0) {
      conn.removeAllListeners('message');
      conn.on('message', (message: ArrayBuffer) => {
        if (isYjsRateLimited(ws)) {
          logger.warn('Yjs rate limit exceeded, closing connection', {
            room: roomNanoid,
            user: user.username,
          });
          ws.close(4029, 'Rate limit exceeded');
          return;
        }

        // Security enforcement: Spectators are read-only and cannot mutate CRDT document state
        if (user.isSpectator) {
          try {
            const u8 = new Uint8Array(message);
            const decoder = decoding.createDecoder(u8);
            const messageType = decoding.readVarUint(decoder);
            // messageSync = 0
            if (messageType === 0) {
              const syncType = decoding.readVarUint(decoder);
              // messageYjsUpdate = 2
              if (syncType === 2) {
                logger.warn('Blocked document update from spectator', {
                  room: roomNanoid,
                  user: user.username,
                });
                return;
              }
            }
          } catch {
            // Malformed packet
          }
        }

        for (const listener of origMessageListeners) {
          listener(message);
        }
      });
    }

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

  await finalizeRecording(state.info.id);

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

  stopMasterWorker();

  const snapshotTasks = rooms.map((state) => () => persistSnapshot(state.info.id, state.yDoc));
  await runWithConcurrency(snapshotTasks, 20);

  const recordingTasks = rooms.map((state) => () => flushRecordingBuffer(state.info.id));
  await runWithConcurrency(recordingTasks, 10);

  logger.info('Completed shutdown flush for all rooms');
}

// ─── Idle room cleanup ─────────────────────────────────────────

const ROOM_IDLE_MS = 60 * 60 * 1000; // 1 hour without any connection

export function startIdleCleanup(): ReturnType<typeof setInterval> {
  const interval = setInterval(() => {
    const now = Date.now();
    for (const [nanoid, state] of roomStates.entries()) {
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

export { roomStates };
