/**
 * Chat Handler — Real-time chat over WebSocket.
 *
 * Messages are broadcast to all room members and persisted to Supabase.
 * Emoji reactions can be toggled on/off.
 */
import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import { supabase } from '../services/supabase.js';
import { logger } from '../lib/logger.js';

// ─── Types ──────────────────────────────────────────────────────

interface ChatMessage {
  type: 'chat:message';
  payload: {
    roomId: string;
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
  roomId: string;
  userId: string | null;
  content: string;
  createdAt: string;
}

const messageQueue: QueuedMessage[] = [];
let isFlushingMessages = false;
let flushTimer: NodeJS.Timeout | null = null;

export function queueMessageSave(
  id: string,
  roomId: string,
  userId: string | null,
  content: string,
  createdAt: string,
): void {
  messageQueue.push({ id, roomId, userId, content, createdAt });
  scheduleMessageFlush();
}

function scheduleMessageFlush(): void {
  if (messageQueue.length === 0) return;
  flushTimer = setTimeout(async () => {
    flushTimer = null;
    await flushMessageQueue();
  }, 100); // 100ms micro-batch window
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
          room_id: m.roomId,
          user_id: m.userId,
          content: m.content.slice(0, MAX_MESSAGE_LENGTH),
          created_at: m.createdAt,
        }));
        const { error } = await supabase.from('messages').insert(rows);
        if (error) {
          logger.error('Failed to batch save chat messages — re-queuing', { error: error.message, count: batch.length });
          // BUG-031 fix: re-queue failed messages so they aren't permanently lost
          messageQueue.push(...batch);
        }
      } catch (err) {
        logger.error('Chat batch insert threw — re-queuing', { error: (err as Error).message });
        messageQueue.push(...batch);
      }
    }
  } finally {
    isFlushingMessages = false;
    if (messageQueue.length > 0) {
      scheduleMessageFlush();
    }
  }
}

async function saveReaction(messageId: string, userId: string, emoji: string): Promise<boolean> {
  // Toggle: if reaction exists, remove it; otherwise, add it
  const { data: existing } = await supabase
    .from('message_reactions')
    .select('id')
    .eq('message_id', messageId)
    .eq('user_id', userId)
    .eq('emoji', emoji)
    .maybeSingle();

  if (existing) {
    await supabase.from('message_reactions').delete().eq('id', existing.id);
    return false; // Removed
  }

  await supabase.from('message_reactions').insert({
    message_id: messageId,
    user_id: userId,
    emoji,
  });
  return true; // Added
}

// ─── Incoming Message Handlers ──────────────────────────────────

export function handleChatEvent(
  ws: WebSocket,
  event: ChatEvent | string,
  roomId: string,
  userId: string | null,
  username: string,
  avatarUrl: string,
): void {
  try {
    const msg = (typeof event === 'string' ? JSON.parse(event) : event) as ChatEvent;

    switch (msg.type) {
      case 'chat:message':
        handleChatMessage(ws, msg, roomId, userId, username, avatarUrl);
        break;
      case 'chat:reaction':
        handleChatReaction(ws, msg, userId);
        break;
      default:
        logger.warn('Unknown chat message type', { type: (msg as { type?: string }).type });
    }
  } catch (err) {
    logger.error('Failed to parse chat message', { error: (err as Error).message });
  }
}

// Per-user rate limiting for chat messages (max 5 per second)
const messageRateLimits = new Map<string, number[]>();
const MESSAGE_RATE_LIMIT = 5; // max messages per second per user

export function handleChatMessage(
  ws: WebSocket,
  msg: ChatMessage,
  roomId: string,
  userId: string | null,
  username: string,
  avatarUrl: string,
): void {
  let content = msg.payload.content?.trim();
  if (!content || content.length > MAX_MESSAGE_LENGTH) return;

  // BUG-048 fix: strip HTML tags to prevent stored XSS
  content = content.replace(/<[^>]*>/g, '');
  if (!content) return;

  // Rate-limit message sending per user/socket
  const rateLimitKey = userId ?? (ws as unknown as { _socketId?: string })._socketId ?? roomId;
  const now = Date.now();
  const timestamps = messageRateLimits.get(rateLimitKey) ?? [];
  const recent = timestamps.filter((t) => now - t < 1000);
  if (recent.length >= MESSAGE_RATE_LIMIT) return; // Silently drop excess spam
  recent.push(now);
  messageRateLimits.set(rateLimitKey, recent);

  const clients = roomClients[roomId];
  if (!clients) return;

  // 1. Generate optimistic message ID & timestamp for instant delivery
  const optimisticId = crypto.randomUUID();
  const createdAt = new Date().toISOString();

  const broadcast = JSON.stringify({
    type: 'chat:message',
    payload: {
      id: optimisticId,
      roomId,
      content,
      userId,
      username,
      avatarUrl,
      createdAt,
    },
  });

  // 2. Broadcast immediately to all connected sockets
  for (const client of clients) {
    if (client.ws.readyState === 1 /* OPEN */) {
      try {
        client.ws.send(broadcast);
      } catch {
        // Socket error handled by close listener
      }
    }
  }

  // 3. Queue non-blocking database insert — but only for authenticated users.
  // BUG-015 fix: anonymous messages (userId=null) cause orphaned rows that the
  // messages GET endpoint excludes via inner join, making them invisible.
  if (userId) {
    queueMessageSave(optimisticId, roomId, userId, content, createdAt);
  }
}

// BUG-047 fix: per-user rate limiting for reactions (max 5 per second)
const reactionRateLimits = new Map<string, number[]>();
const REACTION_RATE_LIMIT = 5; // max reactions per second per user

async function handleChatReaction(
  ws: WebSocket,
  msg: ChatReaction,
  userId: string | null,
) {
  if (!userId) return;

  const { messageId, emoji } = msg.payload;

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
      if (c.ws.readyState === ws.OPEN) {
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

/**
 * Disconnect any active chat WebSocket connections for a user in a room (e.g. after ban).
 */
export function disconnectChatUser(roomId: string, userId: string): void {
  const clients = roomClients[roomId];
  if (!clients) return;
  for (const client of [...clients]) {
    if (client.userId === userId) {
      try {
        client.ws.close(4003, 'Banned from room');
      } catch {
        // Socket error
      }
      clients.delete(client);
      wsToClient.delete(client.ws);
    }
  }
  if (clients.size === 0) {
    delete roomClients[roomId];
  }
}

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
    username: (m.users as Record<string, unknown> ?? {}).display_name
      ?? (m.users as Record<string, unknown> ?? {}).username
      ?? 'User',
    avatar_url: (m.users as Record<string, unknown> ?? {}).avatar_url ?? '',
    reactions: m.message_reactions ?? [],
  }));
}

export { QUICK_REACTIONS };
