import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@clerk/clerk-react';
import { apiGet } from '../services/api';

interface RoomCard {
  nanoid: string;
  title: string;
  description: string;
  room_type: string;
  language: string;
  member_count: number;
  is_live: boolean;
  trending_score?: number;
}

type Tab = 'live' | 'trending' | 'my_college' | 'tutorials';

const TABS: Array<{ key: Tab; label: string; icon: string }> = [
  { key: 'live', label: 'Live Now', icon: '●' },
  { key: 'trending', label: 'Trending', icon: '↑' },
  { key: 'my_college', label: 'My College', icon: '◇' },
  { key: 'tutorials', label: 'Tutorials', icon: '▸' },
];

function RoomCardSkeleton() {
  return (
    <div className="rounded-xl border border-surface-800/60 bg-surface-900/60 p-4">
      <div className="skeleton mb-2.5 h-5 w-3/4" />
      <div className="skeleton mb-3.5 h-3.5 w-full" />
      <div className="flex gap-2">
        <div className="skeleton h-5 w-16 rounded-full" />
        <div className="skeleton h-5 w-20 rounded-full" />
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

  useEffect(() => {
    fetchRooms();
  }, [activeTab]);

  async function fetchRooms() {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ tab: activeTab, limit: '20' });
      const data = await apiGet<RoomCard[]>(`/rooms/discover?${params}`);
      setRooms(data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not connect to server');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      {/* ─── Hero Section ─────────────────────────────── */}
      <section className="relative overflow-hidden border-b border-surface-800/60">
        {/* Background atmosphere */}
        <div className="absolute inset-0 bg-gradient-to-b from-surface-900 via-surface-950 to-surface-950" />
        <div className="absolute top-0 left-1/4 h-64 w-96 -translate-x-1/2 rounded-full bg-brand-500/5 blur-[120px]" />
        <div className="absolute bottom-0 right-1/4 h-48 w-72 translate-x-1/2 rounded-full bg-accent-500/5 blur-[100px]" />

        <div className="relative px-6 py-16 text-center sm:py-20">
          <div className="mx-auto max-w-2xl">
            <div className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-surface-700/60 bg-surface-800/40 px-3 py-1 text-[10px] font-medium tracking-wide text-surface-400">
              <span className="h-1.5 w-1.5 rounded-full bg-brand-500 animate-pulse-subtle" />
              {rooms.length} rooms live now
            </div>

            <h1 className="mb-3 text-balance text-4xl font-bold tracking-tight text-white sm:text-5xl">
              Code together
              <span className="text-brand-400"> in real time</span>
            </h1>

            <p className="mx-auto mb-8 max-w-lg text-base leading-relaxed text-surface-400">
              Collaborative coding with live spectating, multi-file editing,
              code execution, and AI-powered assistance — all in your browser.
            </p>

            <div className="flex items-center justify-center gap-3">
              <Link
                to={isSignedIn ? '/create' : '/sign-in'}
                className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-500 transition-all active:scale-[0.97] shadow-lg shadow-brand-600/20"
              >
                <svg className="h-4 w-4" viewBox="0 0 16 16" fill="none">
                  <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
                Create a Room
              </Link>
              <Link
                to="/sign-up"
                className="inline-flex items-center gap-2 rounded-xl border border-surface-700/60 px-5 py-2.5 text-sm font-medium text-surface-300 hover:border-surface-600 hover:text-white transition-all"
              >
                Learn More
                <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none">
                  <path d="M6 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ─── Room Listings ─────────────────────────────── */}
      <section className="flex-1 px-6 py-8">
        <div className="mx-auto max-w-5xl">
          {/* Tab bar */}
          <div className="mb-5 flex items-center gap-1 rounded-xl bg-surface-900/60 border border-surface-800/40 p-1 w-fit">
            {TABS.map((tab) => (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-all ${
                  activeTab === tab.key
                    ? 'bg-brand-600/20 text-brand-300 shadow-sm'
                    : 'text-surface-500 hover:text-surface-300 hover:bg-surface-800/40'
                }`}
              >
                <span className="text-[10px]">{tab.icon}</span>
                {tab.label}
              </button>
            ))}
            {error && (
              <button
                onClick={fetchRooms}
                className="ml-2 rounded-lg px-2.5 py-1.5 text-[10px] font-medium text-brand-400 hover:text-brand-300 hover:bg-surface-800/40 transition-colors"
              >
                Retry ↻
              </button>
            )}
          </div>

          {/* ── Loading ── */}
          {loading && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => <RoomCardSkeleton key={i} />)}
            </div>
          )}

          {/* ── Error ── */}
          {!loading && error && (
            <div className="flex flex-col items-center justify-center rounded-xl border border-error/20 bg-error/5 px-6 py-12 text-center">
              <svg className="mb-3 h-10 w-10 text-error/60" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                <circle cx="12" cy="12" r="10" />
                <path d="M12 8v4M12 16h.01" strokeLinecap="round" />
              </svg>
              <p className="mb-1 text-sm font-medium text-error">{error}</p>
              <p className="mb-4 text-xs text-surface-500">The server may be unavailable</p>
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
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-surface-700/50 px-6 py-16 text-center">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-surface-800/60">
                <svg className="h-6 w-6 text-surface-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M15 15l-2 5L9 9l11 4-5 2zm0 0l5 5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
              <p className="mb-1 text-sm font-medium text-surface-400">No rooms yet</p>
              <p className="mb-5 text-xs text-surface-600">Be the first one to create a room and start coding together</p>
              <Link
                to={isSignedIn ? '/create' : '/sign-in'}
                className="rounded-lg bg-brand-600 px-4 py-2 text-xs font-medium text-white hover:bg-brand-500 transition-colors"
              >
                Create a Room →</Link>
            </div>
          )}

          {/* ── Grid ── */}
          {!loading && !error && rooms.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {rooms.map((room) => (
                <Link
                  key={room.nanoid}
                  to={`/room/${room.nanoid}`}
                  className="group relative rounded-xl border border-surface-800/60 bg-surface-900/60 p-4 hover:border-brand-700/50 hover:bg-surface-900 transition-all hover:shadow-lg hover:shadow-brand-900/10 active:scale-[0.98]"
                >
                  <h3 className="mb-1 truncate font-medium text-white group-hover:text-brand-300 transition-colors">
                    {room.title}
                  </h3>
                  {room.description && (
                    <p className="mb-3 line-clamp-2 text-xs leading-relaxed text-surface-500">
                      {room.description}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-md bg-surface-800/80 px-2 py-0.5 text-[10px] font-medium text-surface-400">
                      {room.language}
                    </span>
                    <span className="rounded-md bg-surface-800/80 px-2 py-0.5 text-[10px] font-medium text-surface-400">
                      {room.room_type}
                    </span>
                    <span className="ml-auto inline-flex items-center gap-1 rounded-md bg-green-900/20 px-2 py-0.5 text-[10px] font-medium text-green-400">
                      <span className="h-1.5 w-1.5 rounded-full bg-green-500" />
                      {room.member_count}
                    </span>
                    {room.trending_score && room.trending_score > 0 && (
                      <span className="rounded-md bg-amber-900/20 px-2 py-0.5 text-[10px] font-medium text-amber-400">
                        ↑ {room.trending_score.toFixed(0)}
                      </span>
                    )}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
