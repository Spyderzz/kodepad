/**
 * ChatPanel — Real-time chat sidebar for rooms.
 *
 * Features:
 * - Real-time messages via WebSocket
 * - Message history with infinite scroll
 * - Emoji reactions (quick-reaction buttons)
 * - Markdown code blocks
 * - Enter to send, Shift+Enter for newline
 * - Loading / empty / error states
 */
import { useState, useRef, useEffect, useCallback } from 'react';
import { useAuth } from '@clerk/clerk-react';
import { useChat, type ChatMessage } from '../../hooks/useChat';

interface ChatPanelProps {
  nanoid: string | undefined;
}

const QUICK_REACTIONS = ['👍', '❤️', '😂', '🎉', '🔥', '🚀', '👏', '😢'];

// ─── Message Component ───────────────────────────────────────

function MessageBubble({ msg }: { msg: ChatMessage }) {
  const [showReactions, setShowReactions] = useState(false);

  const time = new Date(msg.created_at).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  // Group reactions by emoji
  const reactionCounts: Record<string, string[]> = {};
  for (const r of msg.reactions ?? []) {
    if (!reactionCounts[r.emoji]) reactionCounts[r.emoji] = [];
    reactionCounts[r.emoji].push(r.user_id);
  }

  return (
    <div
      className="group px-3 py-1.5 hover:bg-surface-800/50 transition-colors"
      onMouseEnter={() => setShowReactions(true)}
      onMouseLeave={() => setShowReactions(false)}
    >
      <div className="flex items-start gap-2">
        {/* Avatar */}
        {msg.avatar_url ? (
          <img
            src={msg.avatar_url}
            alt=""
            className="mt-0.5 h-5 w-5 rounded-full"
          />
        ) : (
          <div className="mt-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-surface-700 text-[10px] text-surface-400">
            {(msg.username ?? '?')[0]}
          </div>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="text-xs font-medium text-surface-300">{msg.username ?? 'User'}</span>
            <span className="text-[10px] text-surface-600">{time}</span>
          </div>
          <p className="mt-0.5 whitespace-pre-wrap text-sm text-surface-200">{msg.content}</p>

          {/* Reactions */}
          <div className="mt-0.5 flex flex-wrap items-center gap-1">
            {Object.entries(reactionCounts).map(([emoji, users]) => (
              <span
                key={emoji}
                className="inline-flex items-center gap-0.5 rounded bg-surface-800 px-1.5 py-0.5 text-xs"
                title={users.join(', ')}
              >
                {emoji} {users.length}
              </span>
            ))}

            {/* Quick reaction buttons (show on hover) */}
            {showReactions && (
              <div className="flex gap-0.5">
                {QUICK_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    className="rounded p-0.5 text-xs hover:bg-surface-700 transition-colors"
                    title={`React with ${emoji}`}
                    // TODO: wire up reaction toggle
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Main ChatPanel ─────────────────────────────────────────

export function ChatPanel({ nanoid }: ChatPanelProps) {
  const { isSignedIn } = useAuth();
  const { messages, sendMessage, loadMore, hasMore, isConnected } = useChat({ nanoid });
  const [input, setInput] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [autoScroll, setAutoScroll] = useState(true);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    if (autoScroll) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, autoScroll]);

  // Track scroll position to determine auto-scroll
  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const isAtBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    setAutoScroll(isAtBottom);

    // Load more when scrolled to top
    if (el.scrollTop < 50 && hasMore) {
      loadMore();
    }
  }, [hasMore, loadMore]);

  // Send message on Enter (Shift+Enter for newline)
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (input.trim()) {
        sendMessage(input);
        setInput('');
      }
    }
  };

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex h-9 items-center justify-between border-b border-surface-800 px-3">
        <span className="text-xs font-medium text-surface-400">Chat</span>
        <span className={`h-1.5 w-1.5 rounded-full ${isConnected ? 'bg-green-500' : 'bg-red-500'}`} />
      </div>

      {/* Messages */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto"
      >
        {hasMore && (
          <div className="px-3 py-2 text-center">
            <button
              type="button"
              onClick={loadMore}
              className="text-[10px] text-surface-500 hover:text-surface-300 transition-colors"
            >
              Load older messages
            </button>
          </div>
        )}

        {messages.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <div className="text-center px-4">
              <p className="text-xs text-surface-600">— No messages yet —</p>
              <p className="mt-1 text-[10px] text-surface-700">Start the conversation!</p>
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <MessageBubble key={msg.id} msg={msg} />
          ))
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className="border-t border-surface-800 p-2">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={isSignedIn ? 'Send a message...' : 'Sign in to chat'}
          disabled={!isSignedIn}
          rows={2}
          className="w-full resize-none rounded bg-surface-800 px-2.5 py-1.5 text-xs text-white placeholder-surface-500 outline-none disabled:opacity-50 focus:ring-1 focus:ring-brand-500"
        />
        <p className="mt-1 text-[10px] text-surface-600">
          Enter to send · Shift+Enter for newline
        </p>
      </div>
    </div>
  );
}
