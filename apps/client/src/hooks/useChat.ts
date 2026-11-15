/**
 * useChat — React hook for WebSocket-based real-time chat.
 *
 * Manages the WebSocket connection to /ws/chat/:nanoid,
 * message history loading, and real-time message/reaction events.
 */
import { useEffect, useRef, useState, useCallback } from 'react';
import { useAuth } from '@clerk/clerk-react';
import { apiGet } from '../services/api';
import { getSessionToken } from '../services/api';

export interface ChatMessage {
  id: string;
  room_id: string;
  content: string;
  user_id: string | null;
  created_at: string;
  username?: string;
  avatar_url?: string;
  reactions?: ChatReaction[];
}

export interface ChatReaction {
  id: string;
  emoji: string;
  user_id: string;
}

export type ChatEvent =
  | { type: 'chat:message'; payload: ChatMessage }
  | { type: 'chat:reaction'; payload: { messageId: string; emoji: string; userId: string; added: boolean } }
  | { type: 'chat:connected'; payload: { userId: string | null } };

interface UseChatOptions {
  nanoid: string | undefined;
}

interface UseChatReturn {
  messages: ChatMessage[];
  sendMessage: (content: string) => void;
  toggleReaction: (messageId: string, emoji: string) => void;
  loadMore: () => void;
  hasMore: boolean;
  isConnected: boolean;
}

const MESSAGE_PAGE_SIZE = 50;

export function useChat({ nanoid }: UseChatOptions): UseChatReturn {
  const { isSignedIn } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(true);
  const [isConnected, setIsConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const offsetRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Connect to chat WebSocket
  useEffect(() => {
    if (!nanoid) return;

    let cancelled = false;
    let backoffMs = 300;
    const MAX_BACKOFF_MS = 30_000;
    let attempt = 0;

    function scheduleReconnect() {
      if (cancelled) return;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      // Cap the attempt count inside a single mount so a permanently down
      // server doesn't loop forever in the background.
      if (attempt >= 10) return;
      reconnectTimerRef.current = setTimeout(() => {
        attempt += 1;
        backoffMs = Math.min(backoffMs * 2, MAX_BACKOFF_MS);
        void connect();
      }, backoffMs);
    }

    async function connect() {
      if (cancelled) return;

      // Load message history first
      try {
        const history = await apiGet<ChatMessage[]>(`/rooms/${nanoid}/messages?limit=${MESSAGE_PAGE_SIZE}`);
        if (!cancelled) {
          setMessages(history ?? []);
          offsetRef.current = history?.length ?? 0;
          setHasMore((history?.length ?? 0) >= MESSAGE_PAGE_SIZE);
        }
      } catch {
        // History load failed — continue with empty
      }

      if (cancelled) return;

      // Build WebSocket URL
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const host = window.location.hostname;
      const port = import.meta.env.DEV ? '3001' : (window.location.port ? window.location.port : '');
      const defaultWsBase = `${protocol}//${host}${port ? `:${port}` : ''}`;
      const wsBase = (import.meta.env.VITE_WS_URL || defaultWsBase).replace(/\/$/, '');
      let wsUrl = `${wsBase}/ws/chat/${nanoid}`;

      // Add auth token if signed in
      if (isSignedIn) {
        const token = await getSessionToken();
        if (token) {
          wsUrl += `?token=${encodeURIComponent(token)}`;
        }
      }

      if (cancelled) return;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!cancelled) {
          setIsConnected(true);
          backoffMs = 300; // reset backoff on a successful connection
          attempt = 0;
        }
      };

      ws.onmessage = (event) => {
        if (cancelled) return;
        try {
          const parsed: ChatEvent = JSON.parse(event.data);

          switch (parsed.type) {
            case 'chat:message':
              setMessages((prev) => [...prev, parsed.payload]);
              break;

            case 'chat:reaction':
              setMessages((prev) =>
                prev.map((msg) => {
                  if (msg.id !== parsed.payload.messageId) return msg;
                  const existingReactions = msg.reactions ?? [];
                  if (parsed.payload.added) {
                    return {
                      ...msg,
                      reactions: [
                        ...existingReactions,
                        { id: crypto.randomUUID(), emoji: parsed.payload.emoji, user_id: parsed.payload.userId },
                      ],
                    };
                  } else {
                    return {
                      ...msg,
                      reactions: existingReactions.filter(
                        (r) => !(r.emoji === parsed.payload.emoji && r.user_id === parsed.payload.userId),
                      ),
                    };
                  }
                }),
              );
              break;

            case 'chat:connected':
              // Connection acknowledged
              break;
          }
        } catch {
          // Ignore malformed messages
        }
      };

      ws.onclose = (event) => {
        if (cancelled) return;
        setIsConnected(false);
        // 1000/1001 are a deliberate close (client nav or server shutdown);
        // anything else (incl. 1012 server restart) should reconnect.
        if (event.code === 1000 || event.code === 1001) return;
        scheduleReconnect();
      };

      ws.onerror = () => {
        if (!cancelled) setIsConnected(false);
      };
    }

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
      wsRef.current?.close(1000, 'component unmount');
      wsRef.current = null;
    };
  }, [nanoid, isSignedIn]);

  // Send a chat message
  const sendMessage = useCallback((content: string) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;

    ws.send(JSON.stringify({
      type: 'chat:message',
      payload: { content: content.trim() },
    }));
  }, []);

  // Toggle an emoji reaction
  const toggleReaction = useCallback((messageId: string, emoji: string) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;

    ws.send(JSON.stringify({
      type: 'chat:reaction',
      payload: { messageId, emoji },
    }));
  }, []);

  // Load older messages
  const loadMore = useCallback(async () => {
    if (!nanoid || !hasMore) return;

    try {
      const older = await apiGet<ChatMessage[]>(
        `/rooms/${nanoid}/messages?limit=${MESSAGE_PAGE_SIZE}&offset=${offsetRef.current}`,
      );
      if (older && older.length > 0) {
        // The API returns messages newest-first; the initial load reverses to
        // chronological order, so the same reversal must apply here before the
        // older page is prepended to the already-chronological list.
        setMessages((prev) => [...older.slice().reverse(), ...prev]);
        offsetRef.current += older.length;
        setHasMore(older.length >= MESSAGE_PAGE_SIZE);
      } else {
        setHasMore(false);
      }
    } catch {
      // Silently fail
    }
  }, [nanoid, hasMore]);

  return { messages, sendMessage, toggleReaction, loadMore, hasMore, isConnected };
}
