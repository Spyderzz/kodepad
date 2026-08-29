import { useState, useCallback, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useAuth } from '@clerk/clerk-react';
import type { SpectatorState, SupportedLanguage, ExecutionResult } from '@kodepad/shared';
import { useYjs } from '../hooks/useYjs';
import { useAwareness, type RemoteUser } from '../hooks/useAwareness';
import { useMultiFile } from '../hooks/useMultiFile';
import { useContributions } from '../hooks/useContributions';
import MonacoEditor from '../components/editor/MonacoEditor';
import { FileTree } from '../components/editor/FileTree';
import { FileTabs } from '../components/editor/FileTabs';
import { RunButton } from '../components/execution/RunButton';
import { LanguageSelector } from '../components/execution/LanguageSelector';
import { ExecutionPanel } from '../components/execution/ExecutionPanel';
import { RecordingTimeline } from '../components/recording/RecordingTimeline';
import { ChatPanel } from '../components/chat/ChatPanel';
import { ContributionPanel } from '../components/room/ContributionPanel';
import { AIPanel } from '../components/ai/AIPanel';
import { GitHubImport } from '../components/room/GitHubImport';
import { CreateShowcaseModal } from '../components/showcase/CreateShowcaseModal';
import { executeCode } from '../services/execute';

type SidebarTab = 'chat' | 'ai' | 'contributions' | 'settings';

const SIDEBAR_TABS: Array<{ key: SidebarTab; label: string; icon: string }> = [
  { key: 'chat', label: 'Chat', icon: '💬' },
  { key: 'ai', label: 'AI', icon: '✦' },
  { key: 'contributions', label: 'Contrib', icon: '◈' },
  { key: 'settings', label: 'Settings', icon: '⚙' },
];

// ─── Skeleton ─────────────────────────────────────────────────

function RoomPageSkeleton() {
  return (
    <div className="flex h-full">
      <div className="flex-1 bg-surface-950 p-4">
        <div className="skeleton mb-3 h-9 w-full" />
        <div className="skeleton h-[calc(100%-3rem)]" />
      </div>
      <div className="w-80 border-l border-surface-800/60 bg-surface-950 p-4">
        <div className="skeleton mb-4 h-9 w-full" />
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="skeleton h-12" />
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── Sub-components ────────────────────────────────────────────

function DelayIndicator({ state }: { state: SpectatorState }) {
  const progress = state.total_delay_ms > 0
    ? 1 - (state.remaining_ms / state.total_delay_ms)
    : 0;
  return (
    <div className="flex items-center gap-1.5 rounded-lg bg-warning/10 px-2.5 py-1 text-[10px] font-medium text-warning">
      <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none">
        <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="2" opacity="0.3" />
        <circle
          cx="8" cy="8" r="6"
          stroke="currentColor" strokeWidth="2"
          strokeDasharray={`${progress * 37.7} ${(1 - progress) * 37.7}`}
          strokeLinecap="round"
          transform="rotate(-90 8 8)"
        />
      </svg>
      <span>Live +{state.delay_seconds}s</span>
    </div>
  );
}

function SignUpCtaBadge() {
  return (
    <Link
      to="/sign-up"
      className="rounded-lg border border-brand-700/30 bg-brand-500/5 px-2.5 py-1 text-[10px] font-medium text-brand-300 hover:bg-brand-500/10 transition-colors"
    >
      Sign up to edit
    </Link>
  );
}

function RemoteUserAvatars({ users }: { users: RemoteUser[] }) {
  return (
    <div className="hidden items-center gap-1 md:flex">
      <span className="mr-0.5 text-[10px] text-surface-600">{users.length}</span>
      <div className="flex -space-x-1.5">
        {users.slice(0, 4).map((u) => (
          <div
            key={u.id}
            className="h-5 w-5 rounded-full border-2 border-surface-950 ring-1 ring-white/10"
            style={{ backgroundColor: u.color }}
            title={u.name}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * Small indicator in the room top-bar showing MCP tool availability.
 * Hidden entirely when MCP is disabled (no servers, no indicator).
 */
function McpStatusIndicator() {
  const [status, setStatus] = useState<{ enabled: boolean; readyCount: number; tooltip: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/v1/ai/context-status')
      .then((res) => {
        if (!res.ok) return null;
        return res.json();
      })
      .then((data) => {
        if (cancelled || !data) return;
        const servers: Array<{ name: string; health: string }> = data.servers ?? [];
        const enabled = data.enabled ?? false;
        if (!enabled || servers.length === 0) return;
        const readyCount = servers.filter((s) => s.health === 'ready').length;
        const tooltip = servers.map((s) => `${s.name}: ${s.health}`).join('\n');
        if (!cancelled) setStatus({ enabled, readyCount, tooltip });
      })
      .catch(() => { /* silent — indicator is best-effort */ });
    return () => { cancelled = true; };
  }, []);

  if (!status || !status.enabled || status.readyCount === 0) return null;

  return (
    <div
      className="flex items-center gap-1.5 rounded-lg bg-success/10 px-2 py-1 text-[10px] font-medium text-success"
      title={status.tooltip}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-success" />
      <span>AI tools</span>
    </div>
  );
}

// ─── Main RoomPage ────────────────────────────────────────────

export default function RoomPage() {
  const { nanoid } = useParams<{ nanoid: string }>();
  const { isSignedIn, isLoaded } = useAuth();
  const [isSpectator] = useState(false);
  const sidebarBadgeTab = 'contributions' as SidebarTab;
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('chat');
  const [fileTreeCollapsed, setFileTreeCollapsed] = useState(false);
  const [showCreateShowcase, setShowCreateShowcase] = useState(false);
  const [spectatorState] = useState<SpectatorState>({
    delay_seconds: 7, is_live: false, remaining_ms: 7000, total_delay_ms: 7000,
  });

  // Yjs
  const { doc, provider, ytext, awareness, isConnected: yjsConnected, isSynced: yjsSynced } = useYjs({
    nanoid: nanoid ?? '',
  });
  const { remoteUsers } = useAwareness(awareness);

  // Multi-file VFS
  const { files, currentFile, openFile, closeFile, createFile, deleteFile, setCurrentFile, getYText } = useMultiFile({
    nanoid, yDoc: doc,
  });

  // Contributions
  const {
    requests, loading: contribLoading, error: contribError,
    hasPendingRequest, requestToContribute, approveRequest,
    rejectRequest, mergeRequest, loadDiff,
  } = useContributions({ nanoid });

  // Language
  const currentVfsFile = files.find((f) => f.path === currentFile);
  const language = (currentVfsFile?.language ?? 'python') as SupportedLanguage;
  // Read the document only when something asks for it. Held as a value, this
  // stringified the entire file on every render of the page.
  const getCode = useCallback(
    () => (currentFile && doc ? getYText(currentFile).toString() : ytext?.toString()) ?? '',
    [currentFile, doc, ytext, getYText],
  );

  // AI code markers state (for amber gutter)
  const [aiCodeMarkers, setAiCodeMarkers] = useState<Array<{
    code: string;
    startLineNumber: number;
    endLineNumber: number;
    generatedAt: string;
  }>>([]);

  const handleAiInsertCode = useCallback((insertedCode: string) => {
    // Line count from the code snippet — we don't know exactly where it lands
    // but we can mark the editor area as AI-touched
    const lines = insertedCode.split('\n').length;
    setAiCodeMarkers((prev) => [
      ...prev,
      {
        code: insertedCode.slice(0, 80) + (insertedCode.length > 80 ? '...' : ''),
        startLineNumber: 1, // The editor handles dynamic position tracking
        endLineNumber: Math.max(1, lines),
        generatedAt: new Date().toISOString(),
      },
    ]);
  }, []);

  // Execution
  const [isRunning, setIsRunning] = useState(false);
  const [execResult, setExecResult] = useState<ExecutionResult | null>(null);
  const [execError, setExecError] = useState<string | null>(null);

  const handleRun = useCallback(async () => {
    if (isRunning) return;
    setIsRunning(true);
    setExecError(null);
    setExecResult(null);
    try {
      const result = await executeCode(language, getCode(), undefined, nanoid);
      setExecResult(result);
    } catch (err) {
      setExecError((err as Error).message || 'Execution failed');
    } finally {
      setIsRunning(false);
    }
  }, [language, getCode, isRunning, nanoid]);

  // Ctrl+Enter to run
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

  const userRole = isSpectator ? 'spectator' : isSignedIn ? 'owner' : null;
  const userId = null;

  // ─── Error State ──────────────────────────────────────────

  if (!nanoid) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center">
          <p className="text-sm text-surface-500">No room specified</p>
          <Link to="/" className="mt-3 inline-flex items-center gap-1.5 text-xs text-brand-400 hover:text-brand-300 transition-colors">
            Back to home
          </Link>
        </div>
      </div>
    );
  }

  // ─── Loading State ────────────────────────────────────────

  const [loading] = useState(false);
  const [error] = useState<string | null>(null);

  if (loading) return <RoomPageSkeleton />;

  if (error) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center">
          <p className="mb-1 text-sm font-medium text-error">{error}</p>
          <p className="mb-4 text-xs text-surface-500">Room not found or unavailable</p>
          <Link to="/" className="inline-flex items-center gap-1.5 text-xs text-brand-400 hover:text-brand-300 transition-colors">
            Back to home
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {/* ─── Top Bar ─────────────────────────────────────── */}
      <div className="flex h-11 items-center justify-between border-b border-surface-800/60 bg-surface-950/90 backdrop-blur-sm px-3">
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium text-white font-mono">
            ~/{nanoid.slice(0, 8)}
          </span>
          <LanguageSelector
            value={language}
            onChange={() => {}}
            disabled
          />
        </div>

        <div className="flex items-center gap-2">
          {isLoaded && !isSignedIn && <SignUpCtaBadge />}
          {isSpectator && <DelayIndicator state={spectatorState} />}
          <RemoteUserAvatars users={remoteUsers} />
          <RunButton onRun={handleRun} isRunning={isRunning} />
          <McpStatusIndicator />
          <div
            className={`h-2 w-2 rounded-full ${
              yjsConnected ? 'bg-success' : yjsSynced ? 'bg-warning' : 'bg-error'
            }`}
            title={yjsConnected ? 'Connected' : yjsSynced ? 'Syncing...' : 'Disconnected'}
          />
        </div>
      </div>

      {/* ─── Main Layout ───────────────────────────────── */}
      <div className="flex flex-1 overflow-hidden">
        {/* File Tree */}
        <FileTree
          files={files}
          currentFile={currentFile}
          onFileSelect={(path) => openFile(path)}
          onFileCreate={(path) => createFile(path)}
          onFileDelete={(path) => deleteFile(path)}
          collapsed={fileTreeCollapsed}
          onToggle={() => setFileTreeCollapsed(!fileTreeCollapsed)}
        />

        {/* Editor Area */}
        <div className="flex flex-1 flex-col">
          <FileTabs
            files={files}
            currentFile={currentFile}
            onSelect={setCurrentFile}
            onClose={closeFile}
          />
          <MonacoEditor
            yDoc={doc}
            provider={provider}
            language={language}
            readOnly={isSpectator}
            locks={[]}
            remoteUsers={remoteUsers}
            filename={(currentVfsFile?.path.split('/').pop()) ?? 'main.py'}
            aiCodeMarkers={aiCodeMarkers}
            roomNanoid={nanoid}
          />
        </div>

        {/* Right Sidebar */}
        <div className="flex w-80 flex-col border-l border-surface-800/60 bg-surface-950">
          {/* Tab bar */}
          <div className="flex h-9 border-b border-surface-800/60">
            {SIDEBAR_TABS.map((tab) => {
              const isActive = sidebarTab === tab.key;
              const hasBadge = tab.key === sidebarBadgeTab;
              return (
                <button
                  key={tab.key}
                  onClick={() => setSidebarTab(tab.key)}
                  className={`relative flex-1 text-[10px] font-semibold uppercase tracking-wider transition-all ${
                    isActive
                      ? 'text-white bg-surface-900/80'
                      : 'text-surface-600 hover:text-surface-400 hover:bg-surface-900/40'
                  }`}
                >
                  {tab.label}
                  {hasBadge && (
                    <span className="absolute right-1.5 top-1 h-1.5 w-1.5 rounded-full bg-brand-500" />
                  )}
                </button>
              );
            })}
          </div>

          {sidebarTab === 'chat' && <ChatPanel nanoid={nanoid} />}
          {sidebarTab === 'ai' && <AIPanel getCode={getCode} language={language} roomNanoid={nanoid} onInsertCode={handleAiInsertCode} />}
          {sidebarTab === 'contributions' && (
            <ContributionPanel
              requests={requests}
              loading={contribLoading}
              error={contribError}
              userRole={userRole}
              userId={userId}
              hasPendingRequest={hasPendingRequest}
              onRequestToContribute={requestToContribute}
              onApprove={approveRequest}
              onReject={rejectRequest}
              onMerge={mergeRequest}
              onLoadDiff={loadDiff}
            />
          )}
          {sidebarTab === 'settings' && (
            <div className="flex-1 overflow-y-auto space-y-3 p-3">
              <GitHubImport nanoid={nanoid} />
              <button
                onClick={() => setShowCreateShowcase(true)}
                className="w-full rounded-xl bg-surface-800/80 px-3 py-2 text-xs font-medium text-surface-300 hover:bg-surface-700/80 hover:text-white transition-colors"
              >
                📼 Publish recording as Showcase
              </button>
              <p className="text-[10px] text-surface-600 text-center">
                Room settings coming soon
              </p>
            </div>
          )}
        </div>
      </div>

      {/* ─── Bottom Panel ───────────────────────────────── */}
      {/* No time callback: a fresh arrow per render restarted the timeline's animation loop. */}
      {!isSpectator && (
        <RecordingTimeline roomNanoid={nanoid} />
      )}
      <ExecutionPanel result={execResult} error={execError} isRunning={isRunning} onRetry={handleRun} />

      {showCreateShowcase && nanoid && (
        <CreateShowcaseModal roomNanoid={nanoid} onClose={() => setShowCreateShowcase(false)} />
      )}
    </div>
  );
}
