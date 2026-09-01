/**
 * Chat Handler — Real-time chat over WebSocket.
 *
 * Messages are broadcast to all room members and persisted to Supabase.
 * Emoji reactions can be toggled on/off.
 */
import crypto from 'node:crypto';
import { WebSocket } from 'ws';
import { supabase } from '../services/supabase.js';
import { logger } from '../lib/logger.js';

// ─── Types ──────────────────────────────────────────────────────

interface ChatMessage {
  type: 'chat:message';
  payload: {
    roomNanoid: string;
    dbRoomId: string;
    content: string;
    userId?: string;
    username?: string;
    avatarUrl?: string;
  };
}

interface ChatReaction {
  type: 'chat:reaction';
  payload: {
    messageId: string;
    emoji: string;
    userId?: string;
  };
}

type ChatEvent = ChatMessage | ChatReaction;

// ─── Room Connection Tracking ───────────────────────────────────

interface ChatClient {
  ws: WebSocket;
  userId: string | null;
  username: string;
  avatarUrl: string;
}

interface RoomClients {
  [roomId: string]: Set<ChatClient>;
}

const roomClients: RoomClients = {};
// BUG-020 fix: O(1) mapping from WebSocket to its room and client object
const wsToClient = new Map<WebSocket, { roomId: string; client: ChatClient }>();

// ─── Constants ──────────────────────────────────────────────────

const MAX_MESSAGE_LENGTH = 2000;
const QUICK_REACTIONS = ['👍', '❤️', '😂', '🎉', '🔥', '🚀', '👏', '😢'];

// ─── Message Persistence (Micro-Batched) ────────────────────────

interface QueuedMessage {
  id: string;
  dbRoomId: string;
  userId: string | null;
  content: string;
  createdAt: string;
}

const messageQueue: QueuedMessage[] = [];
let isFlushingMessages = false;
let flushTimer: NodeJS.Timeout | null = null;

// Hard capacity cap: bound unbounded memory growth if the DB is slow or down.
// When the queue is full we drop the oldest queued messages (FIFO eviction),
// since newer chat is more relevant to deliver than stale backlog.
const MAX_QUEUE_SIZE = 5000;

/**
 * Enforce the hard capacity cap by dropping the oldest queued messages.
 * Logs a warning whenever eviction occurs so overload is observable.
 */
function enforceQueueCap(): void {
  if (messageQueue.length <= MAX_QUEUE_SIZE) return;
  const dropCount = messageQueue.length - MAX_QUEUE_SIZE;
  messageQueue.splice(0, dropCount);
  logger.warn('Chat message queue at capacity — dropping oldest messages', {
    dropped: dropCount,
    cap: MAX_QUEUE_SIZE,
  });
}

export function queueMessageSave(
  id: string,
  dbRoomId: string,
  userId: string | null,
  content: string,
  createdAt: string,
): void {
  messageQueue.push({ id, dbRoomId, userId, content, createdAt });
  enforceQueueCap();
  scheduleMessageFlush();
}

function scheduleMessageFlush(delayMs: number = 100): void {
  if (messageQueue.length === 0 || flushTimer) return;
  flushTimer = setTimeout(async () => {
    flushTimer = null;
    await flushMessageQueue();
  }, delayMs);
}

export async function flushMessageQueue(): Promise<void> {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (isFlushingMessages || messageQueue.length === 0) return;

  isFlushingMessages = true;
  try {
    while (messageQueue.length > 0) {
      const batch = messageQueue.splice(0, 50); // Flush up to 50 messages per SQL insert
      if (batch.length === 0) break;

      try {
        const rows = batch.map((m) => ({
          id: m.id,
          room_id: m.dbRoomId,
          user_id: m.userId,
          content: m.content.slice(0, MAX_MESSAGE_LENGTH),
          created_at: m.createdAt,
        }));
        const { error } = await supabase.from('messages').insert(rows);
        if (error) {
          logger.error('Failed to batch save chat messages — re-queuing', { error: error.message, count: batch.length });
          // BUG-031 fix: re-queue failed messages so they aren't permanently lost
          messageQueue.unshift(...batch);
          enforceQueueCap();
          // Break out of the loop on error to avoid tight spin and schedule retry
          scheduleMessageFlush(2000);
          break;
        }
      } catch (err) {
        logger.error('Chat batch insert threw — re-queuing', { error: (err as Error).message });
        messageQueue.unshift(...batch);
        enforceQueueCap();
        scheduleMessageFlush(2000);
        break;
      }
    }
  } finally {
    isFlushingMessages = false;
  }
}

// ─── Rate Limiting ──────────────────────────────────────────────

const messageRateLimits = new Map<string, number[]>();
const reactionRateLimits = new Map<string, number[]>();

const MESSAGE_RATE_LIMIT = 30; // max 30 messages per minute
const REACTION_RATE_LIMIT = 60; // max 60 reactions per minute

function isRateLimited(map: Map<string, number[]>, key: string, limit: number): boolean {
  const now = Date.now();
  const timestamps = (map.get(key) ?? []).filter((t) => now - t < 60_000);
  if (timestamps.length >= limit) return true;
  timestamps.push(now);
  map.set(key, timestamps);
  return false;
}

// Periodic cleanup of rate limit maps
setInterval(() => {
  const now = Date.now();
  for (const [key, timestamps] of messageRateLimits) {
    const fresh = timestamps.filter((t) => now - t < 60_000);
    if (fresh.length === 0) messageRateLimits.delete(key);
    else messageRateLimits.set(key, fresh);
  }
  for (const [key, timestamps] of reactionRateLimits) {
    const fresh = timestamps.filter((t) => now - t < 60_000);
    if (fresh.length === 0) reactionRateLimits.delete(key);
    else reactionRateLimits.set(key, fresh);
  }
}, 60_000).unref();

// ─── Reactions ──────────────────────────────────────────────────

async function saveReaction(
  messageId: string,
  userId: string,
  emoji: string,
): Promise<boolean> {
  try {
    const { data: existing } = await supabase
      .from('message_reactions')
      .select('id')
      .eq('message_id', messageId)
      .eq('user_id', userId)
      .eq('emoji', emoji)
      .maybeSingle();

    if (existing) {
      await supabase
        .from('message_reactions')
        .delete()
        .eq('id', existing.id);
      return false; // Removed
    }

    const { error } = await supabase
      .from('message_reactions')
      .insert({
        message_id: messageId,
        user_id: userId,
        emoji,
      });

    if (error) {
      // Handle race condition: another concurrent request already inserted (23505 unique_violation)
      if (error.code === '23505') {
        return true;
      }
      logger.error('Failed to insert reaction', { error: error.message, messageId, userId, emoji });
      return false;
    }
    return true; // Added
  } catch (err) {
    logger.error('Error in saveReaction', { error: (err as Error).message, messageId, userId, emoji });
    return false;
  }
}

// ─── Message Handling ───────────────────────────────────────────

export async function handleChatMessage(ws: WebSocket, event: ChatEvent): Promise<void> {
  if (event.type === 'chat:message') {
    await handleTextMessage(ws, event.payload);
  } else if (event.type === 'chat:reaction') {
    await handleReaction(ws, event.payload);
  }
}

export async function handleChatEvent(
  ws: WebSocket,
  parsed: unknown,
  roomNanoid: string,
  dbRoomId: string,
  userId: string | null,
  username: string,
  avatarUrl: string,
): Promise<void> {
  if (!parsed || typeof parsed !== 'object') return;
  const event = parsed as Record<string, unknown>;

  if (event.type === 'chat:message') {
    const rawPayload = (event.payload as Record<string, unknown>) ?? {};
    await handleTextMessage(ws, {
      roomNanoid,
      dbRoomId,
      content: typeof rawPayload.content === 'string' ? rawPayload.content : '',
      userId: userId ?? undefined,
      username,
      avatarUrl,
    });
  } else if (event.type === 'chat:reaction') {
    const rawPayload = (event.payload as Record<string, unknown>) ?? {};
    await handleReaction(ws, {
      messageId: typeof rawPayload.messageId === 'string' ? rawPayload.messageId : '',
      emoji: typeof rawPayload.emoji === 'string' ? rawPayload.emoji : '',
      userId: typeof rawPayload.userId === 'string' ? rawPayload.userId : (userId ?? undefined),
    });
  }
}

async function handleTextMessage(
  ws: WebSocket,
  payload: ChatMessage['payload'],
): Promise<void> {
  const { roomNanoid, dbRoomId, content, userId, username, avatarUrl } = payload;

  if (!content || typeof content !== 'string') return;
  const trimmed = content.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_MESSAGE_LENGTH) return;

  const rateKey = userId ?? 'anonymous';
  if (isRateLimited(messageRateLimits, rateKey, MESSAGE_RATE_LIMIT)) {
    try {
      ws.send(JSON.stringify({
        type: 'chat:error',
        payload: { message: 'Rate limit exceeded. Please slow down.' },
      }));
    } catch {
      // Ignore
    }
    return;
  }

  const messageId = crypto.randomUUID();
  const createdAt = new Date().toISOString();

  // Micro-batch persistence using DB UUID room_id
  queueMessageSave(messageId, dbRoomId, userId ?? null, trimmed, createdAt);

  // Broadcast to all room clients using snake_case contract consistent with REST /messages
  const broadcast = JSON.stringify({
    type: 'chat:message',
    payload: {
      id: messageId,
      room_id: roomNanoid,
      user_id: userId ?? null,
      username: username ?? 'Anonymous',
      avatar_url: avatarUrl ?? '',
      content: trimmed,
      created_at: createdAt,
      reactions: [],
    },
  });

  const clients = roomClients[roomNanoid];
  if (clients) {
    for (const client of clients) {
      if (client.ws.readyState === WebSocket.OPEN) {
        try {
          client.ws.send(broadcast);
        } catch {
          // Ignore failed sends
        }
      }
    }
  }
}

async function handleReaction(
  ws: WebSocket,
  payload: ChatReaction['payload'],
): Promise<void> {
  const { messageId, emoji, userId } = payload;

  if (!messageId || !emoji || !userId) return;
  if (!QUICK_REACTIONS.includes(emoji)) return;

  // Rate-limit reaction events per user
  const now = Date.now();
  const timestamps = reactionRateLimits.get(userId) ?? [];
  const recent = timestamps.filter((t) => now - t < 1000);
  if (recent.length >= REACTION_RATE_LIMIT) return; // Silently drop excess
  recent.push(now);
  reactionRateLimits.set(userId, recent);

  const added = await saveReaction(messageId, userId, emoji);

  // Broadcast reaction update to all room clients
  const broadcast = JSON.stringify({
    type: 'chat:reaction',
    payload: {
      messageId,
      emoji,
      userId,
      added,
    },
  });

  // BUG-020 fix: use O(1) wsToClient lookup instead of iterating all rooms
  const clientInfo = wsToClient.get(ws);
  if (!clientInfo) return;

  const clients = roomClients[clientInfo.roomId];
  if (clients) {
    for (const c of clients) {
      if (c.ws.readyState === WebSocket.OPEN) {
        try {
          c.ws.send(broadcast);
        } catch {
          // Ignore
        }
      }
    }
  }
}

// ─── Connection Lifecycle ───────────────────────────────────────

export function registerChatClient(
  ws: WebSocket,
  roomId: string,
  userId: string | null,
  username: string,
  avatarUrl: string,
): void {
  if (!roomClients[roomId]) {
    roomClients[roomId] = new Set();
  }

  const client: ChatClient = { ws, userId, username, avatarUrl };
  roomClients[roomId].add(client);
  wsToClient.set(ws, { roomId, client });

  logger.debug('Chat client registered', { roomId, username, total: roomClients[roomId].size });
}

export function unregisterChatClient(ws: WebSocket): void {
  // BUG-020 fix: O(1) client lookup and unregistration
  const clientInfo = wsToClient.get(ws);
  if (clientInfo) {
    const { roomId, client } = clientInfo;
    const clients = roomClients[roomId];
    if (clients) {
      clients.delete(client);
      logger.debug('Chat client unregistered', { roomId, remaining: clients.size });
      if (clients.size === 0) {
        delete roomClients[roomId];
      }
    }
    wsToClient.delete(ws);
  }
}

export function ejectChatUser(roomId: string, userId: string): void {
  const clients = roomClients[roomId];
  if (!clients) return;

  for (const client of [...clients]) {
    if (client.userId === userId) {
      try {
        client.ws.close(4003, 'Kicked or banned from room');
      } catch {
        // Ignore
      }
      clients.delete(client);
      wsToClient.delete(client.ws);
    }
  }

  if (clients.size === 0) {
    delete roomClients[roomId];
  }
}

/** Alias for ejectChatUser for backward compatibility */
export const disconnectChatUser = ejectChatUser;

// ─── Message History ────────────────────────────────────────────

export async function getMessageHistory(
  roomId: string,
  offset = 0,
  limit = 50,
) {
  const { data, error } = await supabase
    .from('messages')
    .select(`
      id,
      room_id,
      content,
      created_at,
      user_id,
      users(id, username, display_name, avatar_url),
      message_reactions(id, emoji, user_id)
    `)
    .eq('room_id', roomId)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) {
    logger.error('Failed to fetch message history', { error: error.message, room_id: roomId });
    return [];
  }

  return (data ?? []).reverse().map((m: Record<string, unknown>) => ({
    id: m.id,
    room_id: m.room_id,
    content: m.content,
    created_at: m.created_at,
    user_id: m.user_id,
    user: m.users,
    reactions: ((m.message_reactions as Array<{ id: string; emoji: string; user_id: string }>) ?? []).reduce(
      (acc, r) => {
        acc[r.emoji] = (acc[r.emoji] ?? 0) + 1;
        return acc;
      },
      {} as Record<string, number>,
    ),
  }));
}
