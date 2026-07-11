import { useState, useCallback, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useAuth } from '@clerk/clerk-react';
import type { SpectatorState, SupportedLanguage } from '@kodepad/shared';
import { useYjs } from '../hooks/useYjs';
import { useAwareness } from '../hooks/useAwareness';
import { useMultiFile } from '../hooks/useMultiFile';
import { useContributions } from '../hooks/useContributions';
import MonacoEditor from '../components/editor/MonacoEditor';
import { FileTree } from '../components/editor/FileTree';
import { FileTabs } from '../components/editor/FileTabs';
import { RunButton } from '../components/execution/RunButton';
import { ExecutionPanel } from '../components/execution/ExecutionPanel';
import { ChatPanel } from '../components/chat/ChatPanel';
import { ContributionPanel } from '../components/room/ContributionPanel';
import { AIPanel } from '../components/ai/AIPanel';
import { GitHubImport } from '../components/room/GitHubImport';
import { executeCode } from '../services/execute';
import type { ContributionDiff } from '@kodepad/shared';

type SidebarTab = 'chat' | 'ai' | 'contributions' | 'settings';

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

function DelayIndicator({ state }: { state: SpectatorState }) {
  const progress = state.total_delay_ms > 0 ? 1 - (state.remaining_ms / state.total_delay_ms) : 0;
  return (
    <div className="flex items-center gap-2 rounded-md bg-amber-900/30 px-3 py-1.5 text-xs text-amber-400">
      <svg className="h-4 w-4" viewBox="0 0 16 16" fill="none">
        <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="2" opacity="0.3" />
        <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="2" strokeDasharray={`${progress * 37.7} ${(1 - progress) * 37.7}`} strokeLinecap="round" transform="rotate(-90 8 8)" />
      </svg>
      <span>Live +{state.delay_seconds}s</span>
    </div>
  );
}

function SignUpCtaBadge() {
  return (
    <Link to="/sign-up" className="rounded-md border border-brand-700/50 bg-brand-900/20 px-2.5 py-1 text-xs text-brand-300 hover:bg-brand-900/40 hover:text-brand-200 transition-colors">Sign up to edit</Link>
  );
}

export default function RoomPage() {
  const { nanoid } = useParams<{ nanoid: string }>();
  const { isSignedIn, isLoaded } = useAuth();
  const [loading] = useState(false);
  const [error] = useState<string | null>(null);
  const [isSpectator] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('chat');
  const [fileTreeCollapsed, setFileTreeCollapsed] = useState(false);
  const [spectatorState] = useState<SpectatorState>({ delay_seconds: 7, is_live: false, remaining_ms: 7000, total_delay_ms: 7000 });

  // Yjs
  const { doc, provider, ytext, awareness, isConnected: yjsConnected, isSynced: yjsSynced } = useYjs({ nanoid: nanoid ?? '' });
  const { remoteUsers } = useAwareness(awareness);

  // Multi-file VFS
  const { files, currentFile, openFile, closeFile, createFile, deleteFile, setCurrentFile, getYText } = useMultiFile({ nanoid, yDoc: doc });

  // Contributions
  const { requests, loading: contribLoading, error: contribError, hasPendingRequest, requestToContribute, approveRequest, rejectRequest, mergeRequest, loadDiff } = useContributions({ nanoid });

  // Current language from VFS or default
  const currentVfsFile = files.find((f) => f.path === currentFile);
  const language = (currentVfsFile?.language ?? 'python') as SupportedLanguage;

  // Get code from current file's YText or fallback
  const code = (currentFile && doc ? getYText(currentFile).toString() : ytext?.toString()) ?? '';

  // Execution
  const [isRunning, setIsRunning] = useState(false);
  const [execResult, setExecResult] = useState<{ stdout: string; stderr: string; exit_code: number; time: string; memory: string; status: string } | null>(null);
  const [execError, setExecError] = useState<string | null>(null);

  const handleRun = useCallback(async () => {
    if (isRunning) return;
    setIsRunning(true); setExecError(null); setExecResult(null);
    try {
      const result = await executeCode(language, code);
      setExecResult(result);
    } catch (err) {
      setExecError((err as Error).message || 'Execution failed');
    } finally { setIsRunning(false); }
  }, [language, code, isRunning]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); handleRun(); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [handleRun]);

  // Resolve user role for contribution panel
  const userRole = isSpectator ? 'spectator' : isSignedIn ? 'owner' : null;
  const userId = null; // would come from auth context

  if (loading) return <RoomPageSkeleton />;

  if (error) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center">
          <p className="mb-2 text-lg text-red-400">{error}</p>
          <p className="text-sm text-surface-500">Room not found or unavailable</p>
          <Link to="/" className="mt-4 inline-block text-brand-400 hover:text-brand-300 transition-colors">Back to home</Link>
        </div>
      </div>
    );
  }

  if (!nanoid) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center">
          <p className="text-surface-400">No room specified</p>
          <Link to="/" className="mt-2 inline-block text-brand-400 hover:text-brand-300 transition-colors">Back to home</Link>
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
        </div>
        <div className="flex items-center gap-2">
          {isLoaded && !isSignedIn && <SignUpCtaBadge />}
          {isSpectator && <DelayIndicator state={spectatorState} />}
          {remoteUsers.length > 0 && (
            <div className="hidden items-center gap-1 md:flex">
              <span className="mr-1 text-xs text-surface-500">{remoteUsers.length}</span>
              {remoteUsers.slice(0, 3).map((u) => (
                <div key={u.id} className="h-5 w-5 rounded-full" style={{ backgroundColor: u.color }} title={u.name} />
              ))}
            </div>
          )}
          <RunButton onRun={handleRun} isRunning={isRunning} />
          <div className={`h-2 w-2 rounded-full ${yjsConnected ? 'bg-green-500' : yjsSynced ? 'bg-amber-500' : 'bg-red-500'}`}
            title={yjsConnected ? 'Connected' : yjsSynced ? 'Syncing...' : 'Disconnected'} />
        </div>
      </div>

      {/* Main Layout */}
      <div className="flex flex-1 overflow-hidden">
        {/* File Tree Sidebar */}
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
          {/* File Tabs */}
          <FileTabs files={files} currentFile={currentFile} onSelect={setCurrentFile} onClose={closeFile} />

          {/* Monaco Editor */}
          <MonacoEditor
            yDoc={doc}
            provider={provider}
            language={language}
            readOnly={isSpectator}
            locks={[]}
            remoteUsers={remoteUsers}
            filename={(currentVfsFile?.path.split('/').pop()) ?? 'main.py'}
            onCodeChange={() => {}}
          />
        </div>

        {/* Right Sidebar — Tabbed */}
        <div className="flex w-80 flex-col border-l border-surface-800">
          {/* Sidebar Tabs */}
          <div className="flex h-9 border-b border-surface-800">
            {(['chat', 'ai', 'contributions', 'settings'] as SidebarTab[]).map((tab) => (
              <button
                key={tab}
                onClick={() => setSidebarTab(tab)}
                className={`flex-1 text-[10px] font-medium uppercase tracking-wider transition-colors ${
                  sidebarTab === tab ? 'border-b-2 border-brand-500 text-white bg-surface-800' : 'text-surface-500 hover:text-surface-300 hover:bg-surface-800/50'
                }`}
              >
                {tab === 'chat' ? 'Chat' : tab === 'ai' ? 'AI' : tab === 'contributions' ? 'Contrib' : 'Settings'}
              </button>
            ))}
          </div>

          {sidebarTab === 'chat' && <ChatPanel nanoid={nanoid} />}
          {sidebarTab === 'ai' && <AIPanel code={code} language={language} />}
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
            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              <GitHubImport nanoid={nanoid} />
              <p className="text-[10px] text-surface-600 text-center">Room settings coming soon</p>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Panel — Execution Output */}
      <ExecutionPanel result={execResult} error={execError} isRunning={isRunning} onRetry={handleRun} />
    </div>
  );
}
