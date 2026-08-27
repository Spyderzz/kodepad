import React, { useState, useEffect } from 'react';
import { apiGet } from '../../services/api.js';

interface LeaderboardEntry {
  rank: number;
  user_id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  score: number;
  breakdown: {
    room_create: number;
    contribution_approved: number;
    execution_run: number;
    room_join: number;
  };
}

interface CollegeLeaderboardProps {
  collegeId: string;
  _currentUserId?: string;
}

function getWeekString(offset: number = 0): string {
  const now = new Date();
  now.setUTCDate(now.getUTCDate() + offset * 7);
  const year = now.getUTCFullYear();
  const startOfYear = new Date(Date.UTC(year, 0, 1));
  const diff = now.getTime() - startOfYear.getTime();
  const week = Math.ceil((diff / 86400000 + startOfYear.getUTCDay() + 1) / 7);
  return `${year}-${String(week).padStart(2, '0')}`;
}

function getActivityLabel(type: string): string {
  switch (type) {
    case 'room_create': return 'Rooms created';
    case 'contribution_approved': return 'Contributions approved';
    case 'execution_run': return 'Code runs';
    case 'room_join': return 'Rooms joined';
    default: return type;
  }
}

export function CollegeLeaderboard({ collegeId, _currentUserId }: CollegeLeaderboardProps) {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [userRank, setUserRank] = useState<LeaderboardEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'current' | 'previous'>('current');

  const fetchLeaderboard = async (week: string) => {
    setLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams({ week, limit: '50' });
      const [entriesData, myRank] = await Promise.all([
        apiGet<LeaderboardEntry[]>(`/colleges/${collegeId}/leaderboard?${params}`),
        apiGet<LeaderboardEntry | null>(`/colleges/${collegeId}/leaderboard/me?${params}`),
      ]);

      setEntries(entriesData);
      if (myRank) setUserRank(myRank);
    } catch (err) {
      setError('Failed to load leaderboard');
      // eslint-disable-next-line no-console
      console.error('Leaderboard fetch error:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLeaderboard(getWeekString());
  }, [collegeId, activeTab]);

  // ─── Loading State ──────────────────────────────────────────
  if (loading) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-semibold text-surface-900 dark:text-surface-100">Weekly Leaderboard</h2>
          <div className="flex gap-2">
            <button className="px-3 py-1 text-sm rounded-lg bg-accent-600 text-white">This Week</button>
            <button className="px-3 py-1 text-sm rounded-lg bg-surface-200 dark:bg-surface-700 text-surface-600 dark:text-surface-300">Previous Week</button>
          </div>
        </div>
        {[...Array(5)].map((_, i) => (
          <div key={i} className="animate-pulse">
            <div className="flex items-center gap-4 p-4 bg-surface-100 dark:bg-surface-800 rounded-lg">
              <div className="w-8 h-8 rounded-full bg-surface-200 dark:bg-surface-700" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-3/4 skeleton" />
                <div className="h-3 w-1/2 skeleton" />
              </div>
              <div className="w-16 h-6 skeleton" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  // ─── Error State ────────────────────────────────────────────
  if (error) {
    return (
      <div className="text-center py-8">
        <p className="text-error mb-4">{error}</p>
        <button
          className="px-4 py-2 bg-accent-600 text-white rounded-lg hover:bg-accent-700 transition-colors"
          onClick={() => fetchLeaderboard(getWeekString())}
        >
          Retry
        </button>
      </div>
    );
  }

  // ─── Empty State ────────────────────────────────────────────
  if (entries.length === 0) {
    return (
      <div className="text-center py-12 text-surface-400">
        <div className="text-4xl mb-2">🏆</div>
        <p className="text-lg font-medium text-surface-300 dark:text-surface-400">No activity this week</p>
        <p className="text-sm mt-1">Be the first to code in your college rooms!</p>
      </div>
    );
  }

  // ─── Leaderboard ────────────────────────────────────────────
  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-4">
        <h2 className="text-xl font-semibold text-surface-900 dark:text-surface-100">Weekly Leaderboard</h2>
        <div className="flex gap-2">
          <button
            className={`px-3 py-1 text-sm rounded-lg transition-colors ${
              activeTab === 'current'
                ? 'bg-accent-600 text-white'
                : 'bg-surface-200 dark:bg-surface-700 text-surface-600 dark:text-surface-300 hover:bg-surface-300 dark:hover:bg-surface-600'
            }`}
            onClick={() => setActiveTab('current')}
          >
            This Week
          </button>
          <button
            className={`px-3 py-1 text-sm rounded-lg transition-colors ${
              activeTab === 'previous'
                ? 'bg-accent-600 text-white'
                : 'bg-surface-200 dark:bg-surface-700 text-surface-600 dark:text-surface-300 hover:bg-surface-300 dark:hover:bg-surface-600'
            }`}
            onClick={() => setActiveTab('previous')}
          >
            Previous Week
          </button>
        </div>
      </div>

      {/* ── Your Rank ──────────────────────────────────────── */}
      {userRank && (
        <div className="mb-4 p-4 bg-accent-50 dark:bg-accent-900/20 border border-accent-200 dark:border-accent-800 rounded-lg">
          <div className="flex items-center gap-3">
            <div className="flex-shrink-0 w-10 h-10 rounded-full bg-accent-100 dark:bg-accent-800 flex items-center justify-center">
              <span className="text-sm font-bold text-accent-700 dark:text-accent-300">#{userRank.rank}</span>
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-medium text-surface-900 dark:text-surface-100">
                {userRank.display_name || userRank.username || 'Anonymous'}
                <span className="ml-2 text-xs text-accent-600 dark:text-accent-400">Your rank</span>
              </p>
              <p className="text-xs text-accent-700 dark:text-accent-400">@{userRank.username || 'unknown'}</p>
            </div>
            <div className="text-right flex-shrink-0">
              <p className="text-2xl font-bold text-accent-600 dark:text-accent-400">{userRank.score}</p>
              <p className="text-xs text-accent-700 dark:text-accent-400">points</p>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-4 gap-2 text-xs">
            {Object.entries(userRank.breakdown).map(([key, value]) => (
              <div key={key} className="bg-white dark:bg-surface-800 rounded p-2 text-center">
                <p className="font-bold text-accent-600 dark:text-accent-400">{value}</p>
                <p className="text-surface-500 dark:text-surface-400 truncate">{getActivityLabel(key)}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Table ──────────────────────────────────────────── */}
      <div className="overflow-hidden bg-surface-50 dark:bg-surface-900 rounded-lg border border-surface-200 dark:border-surface-700">
        <table className="w-full">
          <thead className="bg-surface-100 dark:bg-surface-800 border-b border-surface-200 dark:border-surface-700">
            <tr>
              <th className="px-4 py-3 text-left text-xs font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider">Rank</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider">User</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider hidden md:table-cell">Activity</th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider">Score</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-200 dark:divide-surface-700">
            {entries.map((entry, index) => (
              <tr
                key={entry.user_id}
                className={`transition-colors ${
                  entry.user_id === userRank?.user_id
                    ? 'bg-accent-50 dark:bg-accent-900/10'
                    : 'hover:bg-surface-100 dark:hover:bg-surface-800/50'
                }`}
              >
                <td className="px-4 py-3 whitespace-nowrap">
                  <span className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-sm font-bold ${
                    index === 0
                      ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-300'
                      : index === 1
                        ? 'bg-surface-200 text-surface-700 dark:bg-surface-700 dark:text-surface-300'
                        : index === 2
                          ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
                          : 'text-surface-500 dark:text-surface-400'
                  }`}>
                    {entry.rank}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    {entry.avatar_url ? (
                      <img src={entry.avatar_url} alt="" className="w-8 h-8 rounded-full" />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-surface-200 dark:bg-surface-700 flex items-center justify-center">
                        <span className="text-sm font-medium text-surface-500 dark:text-surface-400">
                          {entry.display_name?.[0] || entry.username?.[0] || '?'}
                        </span>
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="font-medium text-surface-900 dark:text-surface-100 truncate">
                        {entry.display_name || entry.username || 'Anonymous'}
                      </p>
                      <p className="text-xs text-surface-500 dark:text-surface-400 truncate">@{entry.username || 'unknown'}</p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3 hidden md:table-cell">
                  <div className="flex gap-3 text-xs text-surface-500 dark:text-surface-400">
                    {Object.entries(entry.breakdown).map(([key, value]) => (
                      <span key={key} className="flex items-center gap-1">
                        <span className="font-medium text-surface-700 dark:text-surface-300">{value}</span>
                        <span className="capitalize">{key.replace(/_/g, ' ')}</span>
                      </span>
                    ))}
                  </div>
                </td>
                <td className="px-4 py-3 text-right font-semibold text-surface-900 dark:text-surface-100">
                  {entry.score}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-surface-500 dark:text-surface-400 text-center mt-2">
        Scoring: Room created (10pts) · Contribution approved (20pts) · Code execution (1pt) · Room joined (2pts)
      </p>
    </div>
  );
}