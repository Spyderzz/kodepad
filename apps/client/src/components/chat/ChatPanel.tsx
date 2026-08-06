/**
 * ChatPanel — Real-time chat sidebar for rooms.
 *
 * Features:
 * - Real-time messages via WebSocket
 * - Infinite scroll for history
 * - Emoji quick-reactions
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

function MessageBubble({ msg }: { msg: ChatMessage }) {
  const [showReactions, setShowReactions] = useState(false);

  const time = new Date(msg.created_at).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  const reactionCounts: Record<string, string[]> = {};
  for (const r of msg.reactions ?? []) {
    if (!reactionCounts[r.emoji]) reactionCounts[r.emoji] = [];
    reactionCounts[r.emoji].push(r.user_id);
  }

  return (
    <div
      className="group px-3 py-2 hover:bg-surface-800/30 transition-colors"
      onMouseEnter={() => setShowReactions(true)}
      onMouseLeave={() => setShowReactions(false)}
    >
      <div className="flex items-start gap-2.5">
        {msg.avatar_url ? (
          <img src={msg.avatar_url} alt="" className="mt-0.5 h-6 w-6 rounded-full object-cover" />
        ) : (
          <div className="mt-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-surface-700/60 text-[10px] font-medium text-surface-400">
            {(msg.username ?? '?')[0].toUpperCase()}
          </div>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="text-xs font-semibold text-surface-300">{msg.username ?? 'User'}</span>
            <span className="text-[10px] text-surface-600">{time}</span>
          </div>
          <p className="mt-0.5 whitespace-pre-wrap text-sm leading-relaxed text-surface-200">{msg.content}</p>

          {/* Reactions */}
          <div className="mt-1 flex flex-wrap items-center gap-1">
            {Object.entries(reactionCounts).map(([emoji, users]) => (
              <span
                key={emoji}
                className="inline-flex items-center gap-0.5 rounded-md bg-surface-800/60 px-1.5 py-0.5 text-xs"
                title={users.join(', ')}
              >
                {emoji} <span className="text-surface-500">{users.length}</span>
              </span>
            ))}

            {showReactions && (
              <div className="flex gap-0.5">
                {QUICK_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    className="rounded p-0.5 text-xs hover:bg-surface-700/60 transition-colors"
                    title={`React with ${emoji}`}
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

export function ChatPanel({ nanoid }: ChatPanelProps) {
  const { isSignedIn } = useAuth();
  const { messages, sendMessage, loadMore, hasMore, isConnected } = useChat({ nanoid });
  const [input, setInput] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [autoScroll, setAutoScroll] = useState(true);

  useEffect(() => {
    if (autoScroll) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, autoScroll]);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const isAtBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    setAutoScroll(isAtBottom);
    if (el.scrollTop < 50 && hasMore) {
      loadMore();
    }
  }, [hasMore, loadMore]);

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
      <div className="flex h-9 items-center justify-between border-b border-surface-800/60 px-3">
        <span className="text-xs font-semibold text-surface-400">Chat</span>
        <div className="flex items-center gap-1.5">
          <span className={`h-1.5 w-1.5 rounded-full ${isConnected ? 'bg-success' : 'bg-error'}`} />
          <span className="text-[10px] text-surface-600">{isConnected ? 'Live' : 'Offline'}</span>
        </div>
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
              className="text-[10px] text-surface-600 hover:text-surface-400 transition-colors"
            >
              Load older messages
            </button>
          </div>
        )}

        {messages.length === 0 ? (
          <div className="flex h-full items-center justify-center px-4">
            <div className="text-center">
              <div className="mx-auto mb-2 flex h-8 w-8 items-center justify-center rounded-lg bg-surface-800/40">
                <svg className="h-4 w-4 text-surface-600" viewBox="0 0 16 16" fill="none">
                  <path d="M8 1C4.134 1 1 3.686 1 7c0 1.657.833 3.158 2.155 4.202L2 15l3.542-1.78A8.71 8.71 0 008 13c3.866 0 7-2.686 7-6s-3.134-6-7-6z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
              <p className="text-xs text-surface-600">No messages yet</p>
              <p className="mt-0.5 text-[10px] text-surface-700">Start the conversation!</p>
            </div>
          </div>
        ) : (
          messages.map((msg) => <MessageBubble key={msg.id} msg={msg} />)
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className="border-t border-surface-800/60 p-2.5">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={isSignedIn ? 'Send a message...' : 'Sign in to chat'}
          disabled={!isSignedIn}
          rows={2}
          className="w-full resize-none rounded-lg bg-surface-800/60 px-3 py-2 text-xs text-white placeholder-surface-500 outline-none ring-1 ring-surface-700/60 focus:ring-brand-500/30 disabled:opacity-40 transition-all"
        />
        <p className="mt-1 text-[10px] text-surface-600">
          Enter to send · Shift+Enter for newline
        </p>
      </div>
    </div>
  );
}
