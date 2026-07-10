import { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useAuth } from '@clerk/clerk-react';
import type { SpectatorState } from '@kodepad/shared';

// ─── Loading State ─────────────────────────────────────────

function RoomPageSkeleton() {
  return (
    <div className="flex h-full animate-pulse">
      <div className="flex-1 bg-surface-900 p-4">
        <div className="mb-3 h-8 w-full rounded bg-surface-800" />
        <div className="h-[calc(100%-3rem)] rounded bg-surface-800" />
      </div>
      <div className="w-80 border-l border-surface-800 bg-surface-900 p-4">
        <div className="mb-4 h-8 w-full rounded bg-surface-800" />
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-12 rounded bg-surface-800" />
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── Spectator Delay Indicator ────────────────────────────

function DelayIndicator({ state }: { state: SpectatorState }) {
  const progress = state.total_delay_ms > 0
    ? 1 - (state.remaining_ms / state.total_delay_ms)
    : 0;

  return (
    <div className="flex items-center gap-2 rounded-md bg-amber-900/30 px-3 py-1.5 text-xs text-amber-400">
      <svg className="h-4 w-4" viewBox="0 0 16 16" fill="none">
        <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="2" opacity="0.3" />
        <circle
          cx="8"
          cy="8"
          r="6"
          stroke="currentColor"
          strokeWidth="2"
          strokeDasharray={`${progress * 37.7} ${(1 - progress) * 37.7}`}
          strokeLinecap="round"
          transform="rotate(-90 8 8)"
        />
      </svg>
      <span>Live +{state.delay_seconds}s</span>
    </div>
  );
}

// ─── Sign-Up CTA Badge (for anonymous spectators) ────────

function SignUpCtaBadge() {
  return (
    <Link
      to="/sign-up"
      className="rounded-md border border-brand-700/50 bg-brand-900/20 px-2.5 py-1 text-xs text-brand-300 hover:bg-brand-900/40 hover:text-brand-200 transition-colors"
    >
      Sign up to edit
    </Link>
  );
}

// ─── Room Page ────────────────────────────────────────────

export default function RoomPage() {
  const { nanoid } = useParams<{ nanoid: string }>();
  const { isSignedIn, isLoaded } = useAuth();
  const [loading] = useState(false);
  const [error] = useState<string | null>(null);
  const [isSpectator] = useState(false);
  const [spectatorState] = useState<SpectatorState>({
    delay_seconds: 7,
    is_live: false,
    remaining_ms: 7000,
    total_delay_ms: 7000,
  });

  // Loading State
  if (loading) {
    return <RoomPageSkeleton />;
  }

  // Error State
  if (error) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center">
          <p className="mb-2 text-lg text-red-400">{error}</p>
          <p className="text-sm text-surface-500">Room not found or unavailable</p>
          <Link
            to="/"
            className="mt-4 inline-block text-brand-400 hover:text-brand-300 transition-colors"
          >
            Back to home
          </Link>
        </div>
      </div>
    );
  }

  // Empty/Edge: no nanoid
  if (!nanoid) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center">
          <p className="text-surface-400">No room specified</p>
          <Link to="/" className="mt-2 inline-block text-brand-400 hover:text-brand-300 transition-colors">
            Back to home
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {/* Top Bar */}
      <div className="flex h-10 items-center justify-between border-b border-surface-800 bg-surface-900 px-3">
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium text-white">room: {nanoid.slice(0, 8)}</span>
          <span className="text-xs text-surface-500">javascript</span>
        </div>
        <div className="flex items-center gap-2">
          {/* Anonymous sign-up CTA (persistent subtle badge) */}
          {isLoaded && !isSignedIn && <SignUpCtaBadge />}

          {isSpectator && <DelayIndicator state={spectatorState} />}
          <button className="rounded bg-brand-600 px-3 py-1 text-xs font-medium text-white hover:bg-brand-500 transition-colors">
            Run ▶
          </button>
        </div>
      </div>

      {/* Main Layout */}
      <div className="flex flex-1 overflow-hidden">
        {/* Editor Area */}
        <div className="flex flex-1 flex-col">
          {/* Filename Tab */}
          <div className="flex h-9 items-center border-b border-surface-800 bg-surface-900 px-3">
            <span className="text-xs text-surface-400">main.js</span>
          </div>
          {/* Monaco Editor will mount here */}
          <div className="flex-1 bg-surface-950" />
        </div>

        {/* Right Sidebar — Chat */}
        <div className="flex w-80 flex-col border-l border-surface-800">
          <div className="flex h-9 items-center border-b border-surface-800 px-3">
            <span className="text-xs font-medium text-surface-400">Chat</span>
          </div>
          <div className="flex-1 overflow-y-auto p-3">
            <p className="text-center text-xs text-surface-600">— No messages yet —</p>
          </div>
          <div className="border-t border-surface-800 p-2">
            <input
              type="text"
              placeholder={isSignedIn ? 'Send a message...' : 'Sign in to chat'}
              disabled={!isSignedIn}
              className="w-full rounded bg-surface-800 px-2.5 py-1.5 text-xs text-white placeholder-surface-500 outline-none disabled:opacity-50"
            />
          </div>
        </div>
      </div>

      {/* Bottom Panel — Execution Output */}
      <div className="h-32 border-t border-surface-800 bg-surface-950">
        <div className="flex h-7 items-center border-b border-surface-800 px-3">
          <span className="text-xs text-surface-500">Output</span>
        </div>
        <div className="p-3 font-mono text-xs text-surface-500">
          Run your code to see output here
        </div>
      </div>
    </div>
  );
}
