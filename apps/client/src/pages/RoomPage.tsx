import { useState, useCallback, useEffect, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useAuth } from '@clerk/clerk-react';
import type { SpectatorState, SupportedLanguage, ExecutionResult } from '@kodepad/shared';
import { useYjs } from '../hooks/useYjs';
import { useAwareness, type RemoteUser } from '../hooks/useAwareness';
import { useMultiFile } from '../hooks/useMultiFile';
import { useContributions } from '../hooks/useContributions';
import MonacoEditor, { type MonacoEditorHandle } from '../components/editor/MonacoEditor';
import { FileTree } from '../components/editor/FileTree';
import { FileTabs } from '../components/editor/FileTabs';
import { RunButton } from '../components/execution/RunButton';
import { LanguageSelector } from '../components/execution/LanguageSelector';
import { ExecutionPanel } from '../components/execution/ExecutionPanel';
import { RecordingTimeline } from '../components/recording/RecordingTimeline';
import { ChatPanel } from '../components/chat/ChatPanel';
import { ContributionPanel } from '../components/room/ContributionPanel';
import { AIPanel } from '../components/ai/AIPanel';
import { RoomSettingsPanel } from '../components/room/RoomSettingsPanel';
import { CreateShowcaseModal } from '../components/showcase/CreateShowcaseModal';
import { executeCode } from '../services/execute';
import { apiGet } from '../services/api';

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
      <div className="w-80 border-l border-surface-800 bg-surface-950 p-4">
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
    <div className="flex items-center gap-1.5 rounded-lg bg-warning/10 px-2.5 py-1 text-[10px] font-medium text-warning border border-warning/20">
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
      className="rounded-lg border border-brand-700/30 bg-brand-500/10 px-2.5 py-1 text-[11px] font-medium text-brand-300 hover:bg-brand-500/20 transition-colors shadow-xs"
    >
      Sign up to edit
    </Link>
  );
}

function RemoteUserAvatars({ users }: { users: RemoteUser[] }) {
  return (
    <div className="hidden items-center gap-1.5 md:flex">
      <div className="flex -space-x-1.5 overflow-hidden">
        {users.slice(0, 4).map((u) => (
          <div
            key={u.id}
            className="h-6 w-6 rounded-full border-2 border-surface-950 ring-1 ring-white/10 flex items-center justify-center text-[10px] font-bold text-white uppercase shadow-xs"
            style={{ backgroundColor: u.color }}
            title={u.name}
          >
            {u.name.slice(0, 1)}
          </div>
        ))}
      </div>
      <span className="text-[11px] text-surface-400 font-medium">{users.length} active</span>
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
      className="flex items-center gap-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-2 py-1 text-[10px] font-medium text-emerald-400"
      title={status.tooltip}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
      <span>AI Tools</span>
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
  const [showTimeline, setShowTimeline] = useState(false);
  const [stdinInput, setStdinInput] = useState('');
  const [roomTitle, setRoomTitle] = useState('');
  const [roomType, setRoomType] = useState('public');
  const [selectedLanguage, setSelectedLanguage] = useState<SupportedLanguage>('python');
  const [spectatorState] = useState<SpectatorState>({
    delay_seconds: 7, is_live: false, remaining_ms: 7000, total_delay_ms: 7000,
  });

  const editorRef = useRef<MonacoEditorHandle | null>(null);

  // Fetch room metadata
  useEffect(() => {
    if (!nanoid) return;
    let cancelled = false;
    apiGet<{ title?: string; room_type?: string; language?: string }>(`/rooms/${nanoid}`)
      .then((data) => {
        if (cancelled || !data) return;
        if (data.title) setRoomTitle(data.title);
        if (data.room_type) setRoomType(data.room_type);
        if (data.language) setSelectedLanguage(data.language as SupportedLanguage);
      })
      .catch(() => {
        // Silent fallback to defaults
      });
    return () => { cancelled = true; };
  }, [nanoid]);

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

  // Language: from active VFS file or the room's default language
  const currentVfsFile = files.find((f) => f.path === currentFile);
  const language = (currentVfsFile?.language ?? selectedLanguage) as SupportedLanguage;

  const handleLanguageChange = useCallback((newLang: SupportedLanguage) => {
    setSelectedLanguage(newLang);
  }, []);

  // Read code prioritizing: Monaco editor current text -> VFS active file -> Yjs text
  const getCode = useCallback(() => {
    const editorVal = editorRef.current?.getCode();
    if (editorVal && editorVal.length > 0) {
      return editorVal;
    }
    if (currentFile && doc) {
      const vfsVal = getYText(currentFile).toString();
      if (vfsVal.length > 0) return vfsVal;
    }
    const yVal = ytext?.toString();
    if (yVal && yVal.length > 0) return yVal;
    return editorVal ?? '';
  }, [currentFile, doc, ytext, getYText]);

  // AI code markers state (for amber gutter)
  const [aiCodeMarkers, setAiCodeMarkers] = useState<Array<{
    code: string;
    startLineNumber: number;
    endLineNumber: number;
    generatedAt: string;
  }>>([]);

  const handleAiInsertCode = useCallback((insertedCode: string) => {
    const lines = insertedCode.split('\n').length;
    setAiCodeMarkers((prev) => [
      ...prev,
      {
        code: insertedCode.slice(0, 80) + (insertedCode.length > 80 ? '...' : ''),
        startLineNumber: 1,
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
    const codeToRun = getCode();
    if (!codeToRun || codeToRun.trim().length === 0) {
      setExecError('Cannot execute empty code. Type or paste your code into the editor first.');
      return;
    }
    setIsRunning(true);
    setExecError(null);
    setExecResult(null);
    try {
      const result = await executeCode(language, codeToRun, stdinInput || undefined, nanoid);
      setExecResult(result);
    } catch (err) {
      setExecError((err as Error).message || 'Execution failed');
    } finally {
      setIsRunning(false);
    }
  }, [language, getCode, isRunning, nanoid, stdinInput]);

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
    <div className="flex h-full flex-col bg-surface-950 text-surface-200">
      {/* ─── Top Bar ─────────────────────────────────────── */}
      <div className="flex h-11 items-center justify-between border-b border-surface-800/70 bg-surface-950/95 backdrop-blur-md px-3.5 select-none">
        {/* Left: Brand, Breadcrumb, Room info, Language */}
        <div className="flex items-center gap-2.5">
          <Link
            to="/"
            className="flex items-center gap-1.5 font-bold text-xs text-white hover:text-brand-300 transition-colors mr-1"
          >
            <span className="flex h-5 w-5 items-center justify-center rounded-md bg-brand-600 text-[11px] font-black text-white shadow-xs">
              K
            </span>
            <span className="hidden sm:inline tracking-tight">kodepad</span>
          </Link>
          <span className="text-surface-700 text-xs">/</span>

          <span
            className="text-xs font-semibold text-white font-mono truncate max-w-[150px] sm:max-w-[240px]"
            title={roomTitle || nanoid}
          >
            {roomTitle || `~/${nanoid.slice(0, 8)}`}
          </span>

          {roomType && (
            <span className="hidden md:inline-flex rounded-full bg-surface-850 px-2 py-0.5 text-[10px] font-medium text-surface-400 border border-surface-750/70 capitalize">
              {roomType}
            </span>
          )}

          <div className="h-4 w-px bg-surface-800 mx-1 hidden sm:block" />

          <LanguageSelector
            value={language}
            onChange={handleLanguageChange}
            disabled={isSpectator}
          />
        </div>

        {/* Right: Actions, Users, Run, Sync indicator */}
        <div className="flex items-center gap-2.5">
          {/* Replay Scrubber Toggle Button */}
          {!isSpectator && (
            <button
              type="button"
              onClick={() => setShowTimeline(!showTimeline)}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                showTimeline
                  ? 'bg-brand-500/20 text-brand-300 border border-brand-500/40 shadow-xs'
                  : 'bg-surface-900 text-surface-400 hover:text-white hover:bg-surface-850 border border-surface-800'
              }`}
              title={showTimeline ? 'Hide timeline scrubber' : 'Toggle session replay timeline'}
            >
              <svg className="h-3 w-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8">
                <circle cx="8" cy="8" r="6" />
                <polyline points="8 4.5 8 8 10.5 9.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="hidden sm:inline">Replay</span>
            </button>
          )}

          {isLoaded && !isSignedIn && <SignUpCtaBadge />}
          {isSpectator && <DelayIndicator state={spectatorState} />}
          <RemoteUserAvatars users={remoteUsers} />
          <RunButton onRun={handleRun} isRunning={isRunning} />
          <McpStatusIndicator />

          {/* Real-time WebSocket connection pulse dot */}
          <div
            className={`h-2.5 w-2.5 rounded-full transition-all ${
              yjsConnected
                ? 'bg-emerald-400 ring-4 ring-emerald-500/20'
                : yjsSynced
                ? 'bg-amber-400 ring-4 ring-amber-500/20'
                : 'bg-rose-500 ring-4 ring-rose-500/20'
            }`}
            title={yjsConnected ? 'Collaborative editing connected' : yjsSynced ? 'Syncing...' : 'Disconnected'}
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
        <div className="flex flex-1 flex-col overflow-hidden bg-[#0e1320]">
          <FileTabs
            files={files}
            currentFile={currentFile}
            onSelect={setCurrentFile}
            onClose={closeFile}
          />
          <MonacoEditor
            ref={editorRef}
            yDoc={doc}
            provider={provider}
            language={language}
            readOnly={isSpectator}
            locks={[]}
            remoteUsers={remoteUsers}
            filename={(currentVfsFile?.path.split('/').pop()) ?? (language === 'python' ? 'main.py' : language === 'javascript' ? 'index.js' : 'main')}
            aiCodeMarkers={aiCodeMarkers}
            roomNanoid={nanoid}
          />
        </div>

        {/* Right Sidebar */}
        <div className="flex w-80 flex-col border-l border-surface-800/70 bg-surface-950">
          {/* Tab bar */}
          <div className="flex h-9 border-b border-surface-800/70 bg-surface-950">
            {SIDEBAR_TABS.map((tab) => {
              const isActive = sidebarTab === tab.key;
              const hasBadge = tab.key === sidebarBadgeTab;
              return (
                <button
                  key={tab.key}
                  onClick={() => setSidebarTab(tab.key)}
                  className={`relative flex-1 text-[10px] font-semibold uppercase tracking-wider transition-all ${
                    isActive
                      ? 'text-white bg-surface-900 border-b-2 border-brand-500'
                      : 'text-surface-500 hover:text-surface-300 hover:bg-surface-900/50'
                  }`}
                >
                  <span className="mr-1 opacity-70">{tab.icon}</span>
                  {tab.label}
                  {hasBadge && (
                    <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-brand-500" />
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
            <RoomSettingsPanel
              roomNanoid={nanoid}
              isOwner={userRole === 'owner' || !isSpectator}
              onOpenShowcaseModal={() => setShowCreateShowcase(true)}
            />
          )}
        </div>
      </div>

      {/* ─── Bottom Panels ──────────────────────────────── */}
      {/* Session Recording Scrubber (Collapsible) */}
      {showTimeline && !isSpectator && (
        <RecordingTimeline roomNanoid={nanoid} onClose={() => setShowTimeline(false)} />
      )}

      {/* Execution Terminal & Stdin Panel */}
      <ExecutionPanel
        result={execResult}
        error={execError}
        isRunning={isRunning}
        onRetry={handleRun}
        stdin={stdinInput}
        onStdinChange={setStdinInput}
        onClear={() => { setExecResult(null); setExecError(null); }}
      />

      {showCreateShowcase && nanoid && (
        <CreateShowcaseModal roomNanoid={nanoid} onClose={() => setShowCreateShowcase(false)} />
      )}
    </div>
  );
}
