import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@clerk/clerk-react';
import { apiGet } from '../services/api';
import { GitHubImportModal } from '../components/room/GitHubImportModal';

interface RoomCard {
  nanoid: string;
  title: string;
  description: string;
  room_type: string;
  language: string;
  member_count: number;
  is_live: boolean;
  trending_score?: number;
  owner?: {
    id: string;
    username: string;
    display_name?: string | null;
    avatar_url?: string | null;
  } | null;
}

type Tab = 'live' | 'trending' | 'my_college' | 'tutorials';

const TABS: Array<{ key: Tab; label: string }> = [
  { key: 'live', label: 'Live Now' },
  { key: 'trending', label: 'Trending' },
  { key: 'my_college', label: 'My College' },
  { key: 'tutorials', label: 'Tutorials' },
];

function RoomCardSkeleton() {
  return (
    <div className="rounded-lg border border-surface-800 bg-surface-900/50 p-4">
      <div className="skeleton mb-2.5 h-4 w-3/4" />
      <div className="skeleton mb-3.5 h-3 w-full" />
      <div className="flex gap-2">
        <div className="skeleton h-5 w-14 rounded" />
        <div className="skeleton h-5 w-16 rounded" />
      </div>
    </div>
  );
}

export default function HomePage() {
  const { isSignedIn } = useAuth();
  const [rooms, setRooms] = useState<RoomCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>('live');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLang, setSelectedLang] = useState('all');
  const [availableLanguages, setAvailableLanguages] = useState<string[]>([]);
  const [importModalOpen, setImportModalOpen] = useState(false);

  // Fetch available languages from server discovery endpoint
  useEffect(() => {
    apiGet<string[]>('/rooms/discover/languages')
      .then((langs) => {
        if (Array.isArray(langs) && langs.length > 0) {
          setAvailableLanguages(langs);
        }
      })
      .catch(() => {
        // Fallback default list if empty
        setAvailableLanguages(['python', 'javascript', 'typescript', 'cpp', 'rust', 'go']);
      });
  }, []);

  const fetchRooms = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ tab: activeTab, limit: '30' });
      if (searchQuery.trim()) {
        params.set('q', searchQuery.trim());
      }
      if (selectedLang !== 'all') {
        params.set('language', selectedLang);
      }
      const data = await apiGet<RoomCard[]>(`/rooms/discover?${params}`);
      setRooms(data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not connect to server');
    } finally {
      setLoading(false);
    }
  }, [activeTab, searchQuery, selectedLang]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchRooms();
    }, 250);
    return () => clearTimeout(timer);
  }, [fetchRooms]);

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-surface-950 text-surface-100">
      {/* ─── Hero Section ─────────────────────────────── */}
      <section className="relative border-b border-surface-800 bg-surface-950 px-6 pt-16 pb-20 sm:pt-20 sm:pb-24">
        <div className="mx-auto max-w-5xl">
          {/* Eyebrow badge */}
          <div className="mb-6 flex justify-center">
            <Link
              to="/mcp"
              className="inline-flex items-center gap-2 rounded-full border border-blue-500/30 bg-blue-500/10 px-3.5 py-1 text-xs text-blue-400 font-mono hover:bg-blue-500/15 transition-colors"
            >
              <span className="flex h-1.5 w-1.5 rounded-full bg-blue-400 animate-pulse" />
              <span>Model Context Protocol (MCP) Live • Inspect Architecture →</span>
            </Link>
          </div>

          {/* Main Title & Value Prop */}
          <div className="text-center max-w-3xl mx-auto">
            <h1 className="text-4xl sm:text-6xl font-bold tracking-tight text-white mb-6 leading-[1.1]">
              Collaborative coding, <br className="hidden sm:inline" />
              engineered for precision.
            </h1>
            <p className="text-base sm:text-lg text-surface-400 leading-relaxed mb-8 max-w-2xl mx-auto font-normal">
              Sub-millisecond CRDT multiplayer editing, sandboxed polyglot execution, and deep context-aware AI pairing — built directly for engineering teams.
            </p>

            {/* Action buttons */}
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Link
                to={isSignedIn ? '/create' : '/sign-in'}
                className="inline-flex items-center gap-2 rounded-lg bg-white px-5 py-2.5 text-sm font-semibold text-surface-950 hover:bg-surface-200 transition-colors shadow-sm"
              >
                <svg className="h-4 w-4" viewBox="0 0 16 16" fill="none">
                  <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
                Create Room
              </Link>
              <button
                type="button"
                onClick={() => setImportModalOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-surface-700 bg-surface-900 px-5 py-2.5 text-sm font-medium text-surface-200 hover:border-surface-600 hover:text-white transition-colors"
              >
                <svg className="h-4 w-4 text-surface-400" viewBox="0 0 16 16" fill="currentColor">
                  <path fillRule="evenodd" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
                </svg>
                Connect GitHub Repo
              </button>
              <Link
                to="/community"
                className="inline-flex items-center gap-1.5 rounded-lg border border-surface-700 bg-surface-900 px-4 py-2.5 text-sm font-medium text-surface-300 hover:border-surface-600 hover:text-white transition-colors"
              >
                <span>Colleges & Communities</span>
              </Link>
              <Link
                to="/mcp"
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/30 bg-blue-500/10 px-4 py-2.5 text-sm font-medium text-blue-400 hover:bg-blue-500/15 transition-colors"
              >
                <span>MCP Protocol</span>
                <span className="text-xs">→</span>
              </Link>
            </div>
          </div>

          {/* ─── Hero Product Mockup (Interactive Workspace Preview) ─── */}
          <div className="mt-14 rounded-lg border border-surface-800 bg-surface-900 shadow-2xl overflow-hidden">
            {/* Window title bar */}
            <div className="flex h-10 items-center justify-between border-b border-surface-800 bg-surface-950 px-4 text-xs">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-surface-700" />
                <span className="h-2.5 w-2.5 rounded-full bg-surface-700" />
                <span className="h-2.5 w-2.5 rounded-full bg-surface-700" />
                <span className="ml-2 font-mono text-surface-400">kodepad ~ room/demo-workspace</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-brand-400 bg-brand-500/10 px-2 py-0.5 rounded border border-brand-500/20">
                  <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
                  Yjs Connected (3 peers)
                </span>
                <span className="text-[11px] text-surface-500 font-mono">python 3.12</span>
              </div>
            </div>

            {/* Editor Workspace interior */}
            <div className="grid grid-cols-1 md:grid-cols-12 min-h-[280px]">
              {/* Mini sidebar file tree */}
              <div className="hidden md:block md:col-span-3 border-r border-surface-800 bg-surface-950/70 p-3 font-mono text-xs">
                <div className="text-[10px] font-semibold text-surface-500 uppercase tracking-wider mb-2">EXPLORER</div>
                <div className="space-y-1 text-surface-400">
                  <div className="flex items-center gap-1.5 text-surface-300">
                    <span>▾</span> <span>📁 src</span>
                  </div>
                  <div className="flex items-center gap-1.5 pl-4 text-white bg-surface-800/80 py-1 px-1.5 rounded border-l-2 border-brand-500">
                    <span className="text-yellow-400">py</span> main.py
                  </div>
                  <div className="flex items-center gap-1.5 pl-4 text-surface-400 py-0.5">
                    <span className="text-yellow-400">py</span> crdt_engine.py
                  </div>
                  <div className="flex items-center gap-1.5 text-surface-400 mt-2">
                    <span>▸</span> <span>📁 tests</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-surface-400">
                    <span className="text-blue-400">json</span> config.json
                  </div>
                </div>
              </div>

              {/* Code pane with syntax highlighting & simulated live collaboration cursors */}
              <div className="md:col-span-9 p-4 font-mono text-xs leading-relaxed bg-surface-900/90 relative">
                <div className="space-y-1">
                  <div className="text-surface-500"># Kodepad real-time state synchronization via Yjs CRDT</div>
                  <div><span className="text-purple-400">import</span> <span className="text-blue-300">asyncio</span></div>
                  <div><span className="text-purple-400">from</span> <span className="text-blue-300">typing</span> <span className="text-purple-400">import</span> List, Dict</div>
                  <div className="text-surface-600"> </div>
                  <div><span className="text-purple-400">class</span> <span className="text-yellow-300">CollaborativeSession</span>:</div>
                  <div className="pl-4"><span className="text-purple-400">def</span> <span className="text-blue-400">__init__</span>(<span className="text-orange-300">self</span>, room_id: <span className="text-cyan-300">str</span>):</div>
                  <div className="pl-8"><span className="text-orange-300">self</span>.room_id = room_id</div>
                  <div className="pl-8"><span className="text-orange-300">self</span>.peers: List[<span className="text-cyan-300">str</span>] = []</div>
                  <div className="text-surface-600"> </div>
                  <div className="pl-4 relative">
                    <span className="text-purple-400">async def</span> <span className="text-blue-400">broadcast_delta</span>(<span className="text-orange-300">self</span>, update: <span className="text-cyan-300">bytes</span>):
                    {/* Simulated live cursor flag 1 */}
                    <span className="absolute -top-5 left-48 rounded bg-brand-600 px-1.5 py-0.5 text-[9px] text-white font-sans font-medium flex items-center gap-1">
                      <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                      Alex (Host)
                    </span>
                  </div>
                  <div className="pl-8 relative">
                    <span className="text-surface-400"># Broadcast state vector to awareness cluster</span>
                  </div>
                  <div className="pl-8">
                    <span className="text-purple-400">return</span> <span className="text-green-400">True</span>
                    {/* Simulated live cursor flag 2 */}
                    <span className="inline-block ml-2 w-2 h-4 bg-amber-400 animate-pulse align-middle" />
                    <span className="inline-block ml-1 rounded bg-amber-600/90 px-1 py-0.5 text-[9px] text-white font-sans">
                      Sarah typing...
                    </span>
                  </div>
                </div>

                {/* Console Output bar inside mockup */}
                <div className="mt-6 rounded border border-surface-800 bg-surface-950 p-3 font-mono text-[11px]">
                  <div className="flex items-center justify-between text-surface-500 pb-1.5 mb-2 border-b border-surface-800/80">
                    <span>EXECUTION TERMINAL (Judge0 v1.13)</span>
                    <span className="text-green-400">Exit Code: 0</span>
                  </div>
                  <div className="text-surface-300">$ python src/main.py --test-sync</div>
                  <div className="text-surface-400">Connecting WebSocket cluster: wss://kodepad.dev/ws/demo-workspace</div>
                  <div className="text-green-400">✓ 12/12 CRDT vector assertions passed in 14.8ms</div>
                </div>
              </div>
            </div>
          </div>

          {/* Key Metrics / Specs strip */}
          <div className="mt-12 grid grid-cols-2 gap-4 border-y border-surface-800 py-6 sm:grid-cols-4 text-center">
            <div>
              <div className="text-2xl font-bold text-white font-mono">&lt; 50ms</div>
              <div className="text-xs text-surface-400 mt-1">Multiplayer Latency</div>
            </div>
            <div>
              <div className="text-2xl font-bold text-white font-mono">10+ Runtimes</div>
              <div className="text-xs text-surface-400 mt-1">Polyglot Execution</div>
            </div>
            <div>
              <div className="text-2xl font-bold text-white font-mono">CRDT Yjs</div>
              <div className="text-xs text-surface-400 mt-1">Conflict-Free Delta Sync</div>
            </div>
            <div>
              <div className="text-2xl font-bold text-white font-mono">100% Native</div>
              <div className="text-xs text-surface-400 mt-1">Browser-First Architecture</div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── Platform Capabilities Section ─────────────────────────────── */}
      <section className="border-b border-surface-800 bg-surface-950 px-6 py-16">
        <div className="mx-auto max-w-5xl">
          <div className="mb-10 text-center">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white mb-2">
              Architecture designed for high performance
            </h2>
            <p className="text-sm text-surface-400">
              Every detail built with zero fluff — high reliability, fast runtimes, and clean UX.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-surface-800 bg-surface-900 p-5">
              <div className="mb-3 inline-flex h-8 w-8 items-center justify-center rounded border border-surface-700 bg-surface-800 text-brand-400">
                ⚡
              </div>
              <h3 className="text-sm font-semibold text-white mb-1.5">Real-Time CRDT Sync</h3>
              <p className="text-xs text-surface-400 leading-relaxed">
                Powered by Yjs state vectors. Every keystroke, remote cursor, and selection merges seamlessly with zero conflicts.
              </p>
            </div>

            <div className="rounded-lg border border-surface-800 bg-surface-900 p-5">
              <div className="mb-3 inline-flex h-8 w-8 items-center justify-center rounded border border-surface-700 bg-surface-800 text-brand-400">
                📁
              </div>
              <h3 className="text-sm font-semibold text-white mb-1.5">Multi-File Virtual FS</h3>
              <p className="text-xs text-surface-400 leading-relaxed">
                Organize source code into files and directories with tabs, quick switching, and full GitHub repository import.
              </p>
            </div>

            <div className="rounded-lg border border-surface-800 bg-surface-900 p-5">
              <div className="mb-3 inline-flex h-8 w-8 items-center justify-center rounded border border-surface-700 bg-surface-800 text-brand-400">
                ▶
              </div>
              <h3 className="text-sm font-semibold text-white mb-1.5">Sandboxed Execution</h3>
              <p className="text-xs text-surface-400 leading-relaxed">
                Execute Python, TypeScript, Rust, Go, C++, and Java in isolated cloud containers with instant stdout/stderr reporting.
              </p>
            </div>

            <div className="rounded-lg border border-surface-800 bg-surface-900 p-5 flex flex-col justify-between">
              <div>
                <div className="mb-3 inline-flex h-8 w-8 items-center justify-center rounded border border-blue-500/30 bg-blue-500/10 text-blue-400">
                  ✦
                </div>
                <h3 className="text-sm font-semibold text-white mb-1.5 flex items-center justify-between">
                  <span>Model Context Protocol (MCP)</span>
                  <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-mono text-blue-400 border border-blue-500/25">Live</span>
                </h3>
                <p className="text-xs text-surface-400 leading-relaxed">
                  Multi-turn agentic loop connecting Gemini 2.5 directly with room VFS memory, Judge0 compiler logs, and Context7 docs via JSON-RPC 2.0 tool buses.
                </p>
              </div>
              <div className="mt-4 pt-3 border-t border-surface-800/80">
                <Link to="/mcp" className="text-xs text-blue-400 hover:text-blue-300 font-medium inline-flex items-center gap-1">
                  Inspect MCP Tool Bus & Console →
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── Room Discovery Section ─────────────────────────────── */}
      <section id="discover-rooms" className="flex-1 px-6 py-12">
        <div className="mx-auto max-w-5xl">
          {/* Section header */}
          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xl font-bold tracking-tight text-white">Live Coding Rooms</h2>
              <p className="text-xs text-surface-400 mt-0.5">Explore active sessions, join collaborations, or inspect public projects.</p>
            </div>

            <Link
              to={isSignedIn ? '/create' : '/sign-in'}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 hover:bg-brand-500 px-3.5 py-1.5 text-xs font-medium text-white transition-colors self-start sm:self-auto"
            >
              <span>+</span> New Room
            </Link>
          </div>

          {/* Filtering and Search Toolbar */}
          <div className="mb-6 space-y-3">
            {/* Tab strip + Search input */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-surface-800 pb-3">
              <div className="flex items-center gap-1 overflow-x-auto">
                {TABS.map((tab) => (
                  <button
                    key={tab.key}
                    onClick={() => setActiveTab(tab.key)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                      activeTab === tab.key
                        ? 'bg-surface-800 text-white font-semibold'
                        : 'text-surface-400 hover:text-surface-200 hover:bg-surface-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Search input wired to backend ?q= */}
              <div className="relative min-w-[240px]">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search rooms..."
                  className="w-full rounded-md border border-surface-800 bg-surface-900 py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-surface-500 outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500/20"
                />
                <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-surface-500 pointer-events-none" viewBox="0 0 16 16" fill="none">
                  <path d="M7 12A5 5 0 107 2a5 5 0 000 10zM14 14l-3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-surface-500 hover:text-white"
                  >
                    ×
                  </button>
                )}
              </div>
            </div>

            {/* Language filter pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
              <span className="text-[11px] font-mono text-surface-500 mr-1 uppercase">Language:</span>
              <button
                onClick={() => setSelectedLang('all')}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                  selectedLang === 'all'
                    ? 'bg-brand-600 text-white'
                    : 'bg-surface-900 text-surface-400 hover:text-surface-200 border border-surface-800'
                }`}
              >
                All
              </button>
              {availableLanguages.map((lang) => (
                <button
                  key={lang}
                  onClick={() => setSelectedLang(lang)}
                  className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors capitalize ${
                    selectedLang === lang
                      ? 'bg-brand-600 text-white'
                      : 'bg-surface-900 text-surface-400 hover:text-surface-200 border border-surface-800'
                  }`}
                >
                  {lang}
                </button>
              ))}
            </div>
          </div>

          {/* ── Loading ── */}
          {loading && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => <RoomCardSkeleton key={i} />)}
            </div>
          )}

          {/* ── Error ── */}
          {!loading && error && (
            <div className="flex flex-col items-center justify-center rounded-lg border border-red-500/20 bg-red-500/5 px-6 py-12 text-center">
              <p className="mb-1 text-sm font-medium text-red-400">{error}</p>
              <p className="mb-4 text-xs text-surface-500">The server may be unavailable or still starting</p>
              <button
                onClick={fetchRooms}
                className="rounded-lg bg-surface-800 px-4 py-2 text-xs font-medium text-surface-300 hover:bg-surface-700 hover:text-white transition-colors"
              >
                Try Again
              </button>
            </div>
          )}

          {/* ── Empty ── */}
          {!loading && !error && rooms.length === 0 && (
            <div className="flex flex-col items-center justify-center rounded-lg border border-surface-800 bg-surface-900/40 px-6 py-16 text-center">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-surface-800 border border-surface-700 text-surface-400">
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
                  <path d="M14 2v6h6M16 13H8M16 17H8M10 9H8" />
                </svg>
              </div>
              <p className="mb-1 text-sm font-semibold text-white">No rooms found</p>
              <p className="mb-5 text-xs text-surface-500 max-w-sm">
                {searchQuery || selectedLang !== 'all'
                  ? 'No active rooms match your current filters. Try resetting search or select another language.'
                  : 'Be the first to launch a room and collaborate with peers in real time.'}
              </p>
              <div className="flex gap-2">
                {(searchQuery || selectedLang !== 'all') && (
                  <button
                    onClick={() => { setSearchQuery(''); setSelectedLang('all'); }}
                    className="rounded-lg border border-surface-700 bg-surface-800 px-3.5 py-1.5 text-xs font-medium text-surface-300 hover:text-white transition-colors"
                  >
                    Clear Filters
                  </button>
                )}
                <Link
                  to={isSignedIn ? '/create' : '/sign-in'}
                  className="rounded-lg bg-brand-600 hover:bg-brand-500 px-3.5 py-1.5 text-xs font-medium text-white transition-colors"
                >
                  Create Room →
                </Link>
              </div>
            </div>
          )}

          {/* ── Grid ── */}
          {!loading && !error && rooms.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {rooms.map((room) => (
                <Link
                  key={room.nanoid}
                  to={`/room/${room.nanoid}`}
                  className="group flex flex-col justify-between rounded-lg border border-surface-800 bg-surface-900 p-4 hover:border-surface-600 transition-colors"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-1.5">
                      <h3 className="truncate font-semibold text-white group-hover:text-brand-300 transition-colors text-sm">
                        {room.title}
                      </h3>
                      <span className="shrink-0 flex items-center gap-1 rounded bg-surface-800 px-1.5 py-0.5 text-[10px] font-mono text-surface-400">
                        <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
                        {room.member_count}
                      </span>
                    </div>

                    {room.owner && (
                      <div className="flex items-center gap-1.5 mb-2 text-xs text-surface-400">
                        {room.owner.avatar_url ? (
                          <img src={room.owner.avatar_url} alt="" className="h-3.5 w-3.5 rounded-full object-cover" />
                        ) : (
                          <div className="h-3.5 w-3.5 rounded-full bg-brand-500/20 text-[9px] font-bold text-brand-400 flex items-center justify-center">
                            {room.owner.username[0]?.toUpperCase()}
                          </div>
                        )}
                        <span className="truncate text-surface-400 text-[11px]">by @{room.owner.username}</span>
                      </div>
                    )}

                    {room.description && (
                      <p className="mb-4 line-clamp-2 text-xs leading-relaxed text-surface-400">
                        {room.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-surface-800/80 text-[11px]">
                    <span className="rounded bg-surface-800 px-2 py-0.5 font-medium text-surface-300 capitalize">
                      {room.language}
                    </span>
                    <span className="rounded bg-surface-800/60 px-2 py-0.5 text-surface-400 capitalize">
                      {room.room_type}
                    </span>
                    {room.trending_score && room.trending_score > 0 && (
                      <span className="rounded bg-surface-800 px-1.5 py-0.5 text-surface-400 font-mono">
                        ↑ {room.trending_score.toFixed(0)}
                      </span>
                    )}
                    <span className="ml-auto text-surface-500 group-hover:text-white transition-colors font-medium">
                      Join →
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ─── Footer ─────────────────────────────── */}
      <footer className="border-t border-surface-800 bg-surface-950 px-6 py-8 text-xs text-surface-500">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-4 sm:flex-row">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-white">kodepad</span>
            <span>•</span>
            <span>Real-time collaborative coding workspace</span>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-surface-400">
            <Link to="/" className="hover:text-white transition-colors">Rooms</Link>
            <button onClick={() => setImportModalOpen(true)} className="hover:text-white transition-colors">
              GitHub Import
            </button>
            <Link to="/community" className="hover:text-white transition-colors">Communities</Link>
            <Link to="/mcp" className="hover:text-white transition-colors text-blue-400">MCP Protocol</Link>
            <span className="inline-flex items-center gap-1.5 text-green-400 ml-2">
              <span className="h-1.5 w-1.5 rounded-full bg-green-500" />
              All Systems Operational
            </span>
          </div>
        </div>
      </footer>

      <GitHubImportModal
        isOpen={importModalOpen}
        onClose={() => setImportModalOpen(false)}
      />
    </div>
  );
}
