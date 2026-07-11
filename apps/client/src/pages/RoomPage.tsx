import { useState, useCallback, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useAuth } from '@clerk/clerk-react';
import type { SpectatorState } from '@kodepad/shared';
import { useYjs } from '../hooks/useYjs';
import { useAwareness } from '../hooks/useAwareness';
import MonacoEditor from '../components/editor/MonacoEditor';
import { LanguageSelector } from '../components/execution/LanguageSelector';
import { RunButton } from '../components/execution/RunButton';
import { ExecutionPanel } from '../components/execution/ExecutionPanel';
import { ChatPanel } from '../components/chat/ChatPanel';
import { executeCode } from '../services/execute';
import type { SupportedLanguage } from '@kodepad/shared';
import { SUPPORTED_LANGUAGES } from '@kodepad/shared';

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

// ─── Sign-Up CTA Badge ────────────────────────────────────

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

// ─── Remote User Cursor Label ─────────────────────────────

function RemoteUserBadge({ user }: { user: { name: string; color: string } }) {
  return (
    <span
      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-white"
      style={{ backgroundColor: user.color }}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-white/70" />
      {user.name}
    </span>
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

  // ── Yjs Integration ──────────────────────────────────────

  const {
    doc,
    provider,
    ytext,
    awareness,
    isConnected: yjsConnected,
    isSynced: yjsSynced,
  } = useYjs({ nanoid: nanoid ?? '' });

  const { remoteUsers } = useAwareness(awareness);

  // ── Execution State ───────────────────────────────────────

  const [language, setLanguage] = useState<SupportedLanguage>('python');
  const [code, setCode] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [execResult, setExecResult] = useState<{
    stdout: string;
    stderr: string;
    exit_code: number;
    time: string;
    memory: string;
    status: string;
  } | null>(null);
  const [execError, setExecError] = useState<string | null>(null);

  // Get code from Yjs doc or use local state
  const currentCode = ytext?.toString() ?? code;

  const handleRun = useCallback(async () => {
    if (isRunning) return;
    setIsRunning(true);
    setExecError(null);
    setExecResult(null);

    try {
      const result = await executeCode(language, currentCode);
      setExecResult(result);
    } catch (err) {
      setExecError((err as Error).message || 'Execution failed');
    } finally {
      setIsRunning(false);
    }
  }, [language, currentCode, isRunning]);

  // ── Keyboard shortcut: Ctrl+Enter to run ─────────────────

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleRun();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [handleRun]);

  // Filename extension based on language
  const getFilename = (lang: SupportedLanguage): string => {
    const extMap: Record<string, string> = {
      python: 'main.py',
      cpp: 'main.cpp',
      java: 'Main.java',
      javascript: 'main.js',
      typescript: 'main.ts',
      go: 'main.go',
      rust: 'main.rs',
      ruby: 'main.rb',
      php: 'main.php',
      csharp: 'main.cs',
    };
    return extMap[lang] ?? 'main.txt';
  };

  // ── Loading State ────────────────────────────────────────

  if (loading) {
    return <RoomPageSkeleton />;
  }

  // ── Error State ──────────────────────────────────────────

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

  // ── Empty/Edge: no nanoid ────────────────────────────────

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
      <div className="flex h-12 items-center justify-between border-b border-surface-800 bg-surface-900 px-3">
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium text-white">room: {nanoid.slice(0, 8)}</span>

          {/* Language Selector */}
          <LanguageSelector
            value={language}
            onChange={setLanguage}
            disabled={isRunning}
          />
        </div>

        <div className="flex items-center gap-2">
          {/* Anonymous sign-up CTA */}
          {isLoaded && !isSignedIn && <SignUpCtaBadge />}

          {isSpectator && <DelayIndicator state={spectatorState} />}

          {/* Remote users */}
          {remoteUsers.length > 0 && (
            <div className="hidden items-center gap-1 md:flex">
              <span className="mr-1 text-xs text-surface-500">{remoteUsers.length}</span>
              {remoteUsers.slice(0, 3).map((u) => (
                <div
                  key={u.id}
                  className="h-5 w-5 rounded-full"
                  style={{ backgroundColor: u.color }}
                  title={u.name}
                />
              ))}
            </div>
          )}

          {/* Run Button */}
          <RunButton onRun={handleRun} isRunning={isRunning} />

          {/* Yjs connection status */}
          <div
            className={`h-2 w-2 rounded-full ${
              yjsConnected ? 'bg-green-500' : yjsSynced ? 'bg-amber-500' : 'bg-red-500'
            }`}
            title={yjsConnected ? 'Connected' : yjsSynced ? 'Syncing...' : 'Disconnected'}
          />
        </div>
      </div>

      {/* Main Layout */}
      <div className="flex flex-1 overflow-hidden">
        {/* Editor Area */}
        <div className="flex flex-1 flex-col">
          {/* Filename Tab + Remote Users */}
          <div className="flex h-9 items-center justify-between border-b border-surface-800 bg-surface-900 px-3">
            <span className="text-xs text-surface-400">{getFilename(language)}</span>
            <div className="flex items-center gap-1">
              {remoteUsers.map((u) => (
                <RemoteUserBadge key={u.id} user={{ name: u.name, color: u.color }} />
              ))}
            </div>
          </div>

          {/* Monaco Editor with Yjs */}
          <MonacoEditor
            yDoc={doc}
            provider={provider}
            language={language}
            readOnly={isSpectator}
            locks={[]} // TODO: fetch locks from room API
            remoteUsers={remoteUsers}
            filename={getFilename(language)}
            onCodeChange={setCode}
          />
        </div>

        {/* Right Sidebar — Chat */}
        <div className="flex w-80 flex-col border-l border-surface-800">
          <ChatPanel nanoid={nanoid} />
        </div>
      </div>

      {/* Bottom Panel — Execution Output */}
      <ExecutionPanel
        result={execResult}
        error={execError}
        isRunning={isRunning}
        onRetry={handleRun}
      />
    </div>
  );
}
