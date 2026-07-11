/**
 * Chat Handler — Real-time chat over WebSocket.
 *
 * Messages are broadcast to all room members and persisted to Supabase.
 * Emoji reactions can be toggled on/off.
 */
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

interface RoomClients {
  [roomId: string]: Set<{
    ws: WebSocket;
    userId: string | null;
    username: string;
    avatarUrl: string;
  }>;
}

const roomClients: RoomClients = {};

// ─── Constants ──────────────────────────────────────────────────

const MAX_MESSAGE_LENGTH = 2000;
const QUICK_REACTIONS = ['👍', '❤️', '😂', '🎉', '🔥', '🚀', '👏', '😢'];

// ─── Message Persistence ────────────────────────────────────────

async function saveMessage(roomId: string, userId: string | null, content: string) {
  const { data, error } = await supabase
    .from('messages')
    .insert({
      room_id: roomId,
      user_id: userId,
      content: content.slice(0, MAX_MESSAGE_LENGTH),
    })
    .select()
    .single();

  if (error) {
    logger.error('Failed to save chat message', { error: error.message, room_id: roomId });
    return null;
  }

  return data;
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
    const { error } = await supabase
      .from('message_reactions')
      .delete()
      .eq('id', existing.id);

    if (error) {
      logger.error('Failed to remove reaction', { error: error.message });
      return false;
    }
    return false; // removed
  } else {
    const { error } = await supabase
      .from('message_reactions')
      .insert({ message_id: messageId, user_id: userId, emoji });

    if (error) {
      logger.error('Failed to add reaction', { error: error.message });
      return false;
    }
    return true; // added
  }
}

// ─── WebSocket Message Handling ────────────────────────────────

export function handleChatEvent(
  ws: WebSocket,
  parsed: ChatEvent,
  roomId: string,
  userId: string | null,
  username: string,
  avatarUrl: string,
): void {
  switch (parsed.type) {
    case 'chat:message':
      handleChatMessage(ws, parsed, roomId, userId, username, avatarUrl);
      break;
    case 'chat:reaction':
      handleChatReaction(ws, parsed, userId);
      break;
    default:
      // Unknown event type — ignore
      break;
  }
}

async function handleChatMessage(
  ws: WebSocket,
  msg: ChatMessage,
  roomId: string,
  userId: string | null,
  username: string,
  avatarUrl: string,
) {
  const content = msg.payload.content?.trim();
  if (!content || content.length > MAX_MESSAGE_LENGTH) return;

  // Persist to Supabase
  const saved = await saveMessage(roomId, userId, content);
  if (!saved) return;

  // Broadcast to all room clients
  const clients = roomClients[roomId];
  if (!clients) return;

  const broadcast = JSON.stringify({
    type: 'chat:message',
    payload: {
      id: saved.id,
      roomId,
      content: saved.content,
      userId,
      username,
      avatarUrl,
      createdAt: saved.created_at,
    },
  });

  for (const client of clients) {
    if (client.ws.readyState === ws.OPEN) {
      try {
        client.ws.send(broadcast);
      } catch {
        // Ignore send errors
      }
    }
  }
}

async function handleChatReaction(
  ws: WebSocket,
  msg: ChatReaction,
  userId: string | null,
) {
  if (!userId) return;

  const { messageId, emoji } = msg.payload;

  if (!QUICK_REACTIONS.includes(emoji)) return;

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

  // We need the roomId — reactions don't carry it, so find from the ws metadata
  for (const [roomId, clients] of Object.entries(roomClients)) {
    for (const client of clients) {
      if (client.ws === ws) {
        // Found the room — broadcast to all clients in this room
        for (const c of clients) {
          if (c.ws.readyState === ws.OPEN) {
            try {
              c.ws.send(broadcast);
            } catch {
              // Ignore
            }
          }
        }
        return;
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

  roomClients[roomId].add({ ws, userId, username, avatarUrl });

  logger.debug('Chat client registered', { roomId, username, total: roomClients[roomId].size });
}

export function unregisterChatClient(ws: WebSocket): void {
  for (const [roomId, clients] of Object.entries(roomClients)) {
    for (const client of clients) {
      if (client.ws === ws) {
        clients.delete(client);
        logger.debug('Chat client unregistered', { roomId, remaining: clients.size });
        if (clients.size === 0) {
          delete roomClients[roomId];
        }
        return;
      }
    }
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

  return (data ?? []).reverse(); // Return in chronological order
}

export { QUICK_REACTIONS };
