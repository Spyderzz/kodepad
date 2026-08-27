import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { apiGet } from '../services/api';
import type { PublicProfile } from '@kodepad/shared';

function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function getActivityLabel(key: string): string {
  switch (key) {
    case 'room_create': return 'Rooms created';
    case 'contribution_approved': return 'Contributions approved';
    case 'execution_run': return 'Code runs';
    case 'room_join': return 'Rooms joined';
    default: return key;
  }
}

export default function PublicProfilePage() {
  const { slug } = useParams<{ slug: string }>();
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    setLoading(true);
    setError(null);
    apiGet<PublicProfile>(`/users/@${slug}`)
      .then(setProfile)
      .catch((err) => {
        if (err.message?.includes('404') || err.message?.includes('NOT_FOUND')) {
          setError('User not found');
        } else {
          setError(err.message || 'Failed to load profile');
        }
      })
      .finally(() => setLoading(false));
  }, [slug]);

  // ─── Loading ────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-10 space-y-6">
        <div className="flex items-center gap-4">
          <div className="skeleton h-16 w-16 rounded-2xl" />
          <div className="space-y-2">
            <div className="skeleton h-6 w-40" />
            <div className="skeleton h-4 w-60" />
          </div>
        </div>
        <div className="skeleton h-24" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="skeleton h-20" />)}
        </div>
        <div className="skeleton h-12" />
        <div className="skeleton h-12" />
        <div className="skeleton h-32" />
      </div>
    );
  }

  // ─── Not Found ──────────────────────────────────────────────────
  if (error || !profile) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-surface-800/60 border border-surface-700/60 mx-auto">
          <svg className="h-8 w-8 text-surface-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <circle cx="12" cy="12" r="10" />
            <path d="M12 8v4M12 16h.01" strokeLinecap="round" />
          </svg>
        </div>
        <h2 className="mb-1 text-lg font-semibold text-white">User not found</h2>
        <p className="mb-6 text-sm text-surface-500">
          No profile exists for <code>/@{slug}</code>
        </p>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-500 transition-all active:scale-[0.97]"
        >
          <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none">
            <path d="M10 12H6a2 2 0 0 1 0-4h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            <path d="M14 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Back to Home
        </Link>
      </div>
    );
  }

  const { user, bio, skills, github_url, twitter_url, website_url, cp_accounts, portfolio, stats } = profile;

  // ─── Profile Content ────────────────────────────────────────────
  return (
    <div className="mx-auto max-w-2xl px-4 py-10 space-y-6">
      {/* ── Header ── */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
        {user.avatar_url ? (
          <img
            src={user.avatar_url}
            alt="Avatar"
            className="h-16 w-16 rounded-2xl border border-surface-700/60 object-cover shrink-0"
          />
        ) : (
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-surface-800/60 border border-surface-700/60">
            <span className="text-xl font-semibold text-surface-400">
              {(user.display_name ?? user.username ?? 'U')[0]}
            </span>
          </div>
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl font-bold tracking-tight text-white truncate">
              {user.display_name ?? user.username ?? 'Anonymous'}
            </h1>
            <span className="px-2 py-0.5 text-xs font-medium text-surface-400 bg-surface-800/60 rounded-lg">
              @{user.username}
            </span>
          </div>
          <p className="mt-1 text-sm text-surface-500">Member since {formatDate(user.created_at)}</p>
        </div>
      </div>

      {/* ── Bio ── */}
      {bio && (
        <div className="prose prose-invert max-w-none text-sm text-surface-300">
          <p>{bio}</p>
        </div>
      )}

      {/* ── Skills ── */}
      {skills.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {skills.map((skill) => (
            <span
              key={skill}
              className="px-2.5 py-0.5 text-xs font-medium rounded-full bg-brand-500/10 text-brand-400 border border-brand-500/20"
            >
              {skill}
            </span>
          ))}
        </div>
      )}

      {/* ── Social Links ── */}
      {(github_url || twitter_url || website_url) && (
        <div className="flex flex-wrap gap-3 text-sm">
          {github_url && (
            <a
              href={github_url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1 text-surface-400 hover:text-brand-400 transition-colors"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor"><path d="M12 0C5.374 0 0 5.373 0 12c0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.536-1.524.117-3.176 0 0 1.008-.322 3.301 1.23A11.509 11.509 0 0112 5.803c1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576C20.566 21.797 24 17.3 24 12c0-6.627-5.373-12-12-12z"/></svg>
              <span>{github_url.replace(/^https?:\/\/(www\.)?github\.com\//, '')}</span>
            </a>
          )}
          {twitter_url && (
            <a
              href={twitter_url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1 text-surface-400 hover:text-brand-400 transition-colors"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>
              <span>{twitter_url.replace(/^https?:\/\/(www\.)?(twitter\.com|x\.com)\//, '')}</span>
            </a>
          )}
          {website_url && (
            <a
              href={website_url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1 text-surface-400 hover:text-brand-400 transition-colors"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"/><path d="M18 12a2 2 0 000-4 2 2 0 000 4z"/><path d="M12 9v6"/></svg>
              <span>{website_url.replace(/^https?:\/\/(www\.)?/, '')}</span>
            </a>
          )}
        </div>
      )}

      {/* ── Stats Cards ── */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Rooms" value={stats.rooms_created} />
        <StatCard label="Contributions" value={stats.contributions_approved} />
        <StatCard label="Executions" value={stats.executions_run} />
        <StatCard label="Top Language" value={stats.languages_used[0] ?? '—'} />
      </div>

      {/* ── CP Accounts ── */}
      <div className="rounded-2xl border border-surface-800/60 bg-surface-900/60 p-5">
        <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-white">
          <span className="text-lg">🏆</span> CP Accounts
        </h2>
        {cp_accounts.length === 0 ? (
          <p className="text-sm text-surface-500">No competitive programming accounts linked.</p>
        ) : (
          <div className="space-y-3">
            {cp_accounts.map((acc) => (
              <div key={acc.id} className="flex items-center justify-between p-3 rounded-lg bg-surface-800/60 border border-surface-700/60">
                <div className="flex items-center gap-3">
                  <span className="text-lg">{acc.platform === 'codeforces' ? '🏷️' : acc.platform === 'leetcode' ? '🟠' : '🏆'}</span>
                  <div>
                    <p className="font-medium text-white">{acc.platform} @{acc.handle}</p>
                    <p className="text-xs text-surface-500">
                      {acc.rating !== null && <span className="text-warning mr-2">Rating: {acc.rating}</span>}
                      {acc.max_rating !== null && <span className="text-warning mr-2">Max: {acc.max_rating}</span>}
                      {acc.solved_count !== null && <span className="text-success mr-2">Solved: {acc.solved_count}</span>}
                      {acc.verified && <span className="text-success">✓ Verified</span>}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Portfolio ── */}
      <div className="rounded-2xl border border-surface-800/60 bg-surface-900/60 p-5">
        <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-white">
          <span className="text-lg">📌</span> Portfolio
        </h2>
        {portfolio.length === 0 ? (
          <p className="text-sm text-surface-500">No portfolio items pinned yet.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {portfolio.map((item) => (
              <a
                key={item.id}
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="group p-3 rounded-lg bg-surface-800/60 border border-surface-700/60 hover:border-brand-500/50 transition-colors"
              >
                <p className="font-medium text-white truncate group-hover:text-brand-400">{item.title}</p>
                {item.description && <p className="mt-1 text-xs text-surface-500 line-clamp-2">{item.description}</p>}
                <div className="mt-2 flex items-center gap-1.5 text-xs text-surface-500">
                  <span className="px-1.5 py-0.5 rounded bg-surface-700/60 capitalize">{item.type}</span>
                  <span>{item.url.length > 40 ? item.url.slice(0, 40) + '…' : item.url}</span>
                </div>
              </a>
            ))}
          </div>
        )}
      </div>

      {/* ── College ── */}
      {stats.college && (
        <div className="rounded-2xl border border-surface-800/60 bg-surface-900/60 p-5">
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-white">
            <span className="text-lg">🎓</span> College
          </h2>
          <p className="text-white">{stats.college.name}</p>
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-xl border border-surface-800/60 bg-surface-900/60 p-4 text-center">
      <p className="text-2xl font-bold text-white">{value}</p>
      <p className="text-xs text-surface-500 mt-1">{label}</p>
    </div>
  );
}