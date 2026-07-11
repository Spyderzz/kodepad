import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@clerk/clerk-react';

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

const TABS: Array<{ key: Tab; label: string }> = [
  { key: 'live', label: 'Live Now' },
  { key: 'trending', label: 'Trending' },
  { key: 'my_college', label: 'My College' },
  { key: 'tutorials', label: 'Tutorials' },
];

function RoomCardSkeleton() {
  return (
    <div className="animate-pulse rounded-lg border border-surface-800 bg-surface-900 p-4">
      <div className="mb-2 h-5 w-3/4 rounded bg-surface-700" />
      <div className="mb-3 h-4 w-full rounded bg-surface-700" />
      <div className="flex gap-2">
        <div className="h-5 w-16 rounded-full bg-surface-700" />
        <div className="h-5 w-20 rounded-full bg-surface-700" />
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
      const res = await fetch(`/api/v1/rooms/discover?${params}`);
      const body = await res.json();
      if (body.success) {
        setRooms(body.data ?? []);
      } else {
        setError(body.error?.message ?? 'Failed to load rooms');
      }
    } catch {
      setError('Could not connect to server');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      {/* Hero Section */}
      <section className="border-b border-surface-800 bg-gradient-to-b from-surface-900 to-surface-950 px-6 py-16 text-center">
        <h1 className="mb-3 text-4xl font-bold text-white">Code Together in Real Time</h1>
        <p className="mb-8 text-lg text-surface-400">
          Collaborative coding with live spectating, code execution, and AI-powered ghost text — all in your browser.
        </p>
        <Link to={isSignedIn ? '/create' : '/sign-in'} className="inline-block rounded-lg bg-brand-600 px-6 py-3 text-base font-semibold text-white hover:bg-brand-500 transition-colors">
          Create a Room
        </Link>
      </section>

      {/* Room Listings */}
      <section className="flex-1 px-6 py-8">
        <div className="mx-auto max-w-4xl">
          {/* Tabs */}
          <div className="mb-4 flex items-center gap-1">
            {TABS.map((tab) => (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeTab === tab.key ? 'bg-brand-600 text-white' : 'text-surface-400 hover:text-white hover:bg-surface-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
            {error && (
              <button onClick={fetchRooms} className="ml-auto text-xs text-brand-400 hover:text-brand-300 transition-colors">Retry</button>
            )}
          </div>

          {/* Loading State */}
          {loading && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => <RoomCardSkeleton key={i} />)}
            </div>
          )}

          {/* Error State */}
          {!loading && error && (
            <div className="rounded-lg border border-red-800 bg-red-900/20 p-8 text-center">
              <p className="mb-2 text-red-400">{error}</p>
              <button onClick={fetchRooms} className="text-sm text-surface-400 hover:text-white transition-colors">Try again</button>
            </div>
          )}

          {/* Empty State */}
          {!loading && !error && rooms.length === 0 && (
            <div className="rounded-lg border border-dashed border-surface-700 p-12 text-center">
              <p className="mb-2 text-surface-400">No rooms yet</p>
              <p className="mb-4 text-sm text-surface-500">Be the first to create one!</p>
              <Link to={isSignedIn ? '/create' : '/sign-in'} className="text-brand-400 hover:text-brand-300 transition-colors">Create a room →</Link>
            </div>
          )}

          {/* Room Cards */}
          {!loading && !error && rooms.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {rooms.map((room) => (
                <Link key={room.nanoid} to={`/room/${room.nanoid}`}
                  className="group rounded-lg border border-surface-800 bg-surface-900 p-4 hover:border-brand-700 hover:bg-surface-800 transition-all">
                  <h3 className="mb-1 truncate font-medium text-white group-hover:text-brand-300 transition-colors">{room.title}</h3>
                  {room.description && <p className="mb-3 line-clamp-2 text-sm text-surface-400">{room.description}</p>}
                  <div className="flex flex-wrap gap-2">
                    <span className="rounded-full bg-surface-800 px-2.5 py-0.5 text-xs text-surface-400">{room.language}</span>
                    <span className="rounded-full bg-surface-800 px-2.5 py-0.5 text-xs text-surface-400">{room.room_type}</span>
                    <span className="rounded-full bg-green-900/50 px-2.5 py-0.5 text-xs text-green-400">{room.member_count} watching</span>
                    {room.trending_score && room.trending_score > 0 && (
                      <span className="rounded-full bg-amber-900/50 px-2.5 py-0.5 text-xs text-amber-400">🔥 {room.trending_score.toFixed(0)}</span>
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
