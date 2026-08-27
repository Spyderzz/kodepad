import { useState, useEffect, useCallback } from 'react';
import { useAuth, useUser } from '@clerk/clerk-react';
import { useNavigate, Link } from 'react-router-dom';
import { apiPatch, apiDelete, apiGet, apiPost } from '../services/api';
import { CollegeVerification } from '../components/room/CollegeVerification';
import { CollegeLeaderboard } from '../components/room/CollegeLeaderboard';
import { CollegeEvents } from '../components/room/CollegeEvents';
import type { CpAccount, PortfolioItem } from '@kodepad/shared';

interface MeResponse {
  id: string;
  username: string | null;
  display_name: string | null;
  email: string | null;
  bio: string;
  skills: string[];
  github_url: string;
  twitter_url: string;
  website_url: string;
  profile_slug: string | null;
  cp_accounts: CpAccount[];
  portfolio: PortfolioItem[];
}

export default function ProfileSettingsPage() {
  const { isSignedIn, isLoaded } = useAuth();
  const { user } = useUser();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [verifiedCollege, setVerifiedCollege] = useState<{ id: string; name: string } | null>(null);

  // Profile form state
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [skills, setSkills] = useState<string[]>([]);
  const [skillsInput, setSkillsInput] = useState('');
  const [githubUrl, setGithubUrl] = useState('');
  const [twitterUrl, setTwitterUrl] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [profileSlug, setProfileSlug] = useState('');
  const [cpAccounts, setCpAccounts] = useState<CpAccount[]>([]);
  const [portfolio, setPortfolio] = useState<PortfolioItem[]>([]);
  const [newCpPlatform, setNewCpPlatform] = useState<CpAccount['platform']>('codeforces');
  const [newCpHandle, setNewCpHandle] = useState('');
  const [newPortfolio, setNewPortfolio] = useState({
    type: 'room' as PortfolioItem['type'],
    title: '',
    description: '',
    url: '',
  });

  const loadProfile = useCallback(async () => {
    try {
      const data = await apiGet<MeResponse>('/profile/me');
      setDisplayName(data.display_name ?? '');
      setUsername(data.username ?? '');
      setBio(data.bio ?? '');
      setSkills(data.skills ?? []);
      setGithubUrl(data.github_url ?? '');
      setTwitterUrl(data.twitter_url ?? '');
      setWebsiteUrl(data.website_url ?? '');
      setProfileSlug(data.profile_slug ?? '');
      setCpAccounts(data.cp_accounts ?? []);
      setPortfolio(data.portfolio ?? []);
    } catch (err) {
      setMessage({ type: 'error', text: (err as Error).message || 'Failed to load profile' });
    }
  }, []);

  useEffect(() => {
    if (isLoaded && !isSignedIn) {
      navigate('/sign-in');
      return;
    }
    if (isSignedIn) {
      loadProfile();
    }
    setLoading(false);
  }, [isLoaded, isSignedIn, navigate, loadProfile]);

  // ─── Save Profile ──────────────────────────────────────────────
  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      await apiPatch('/profile/me', {
        display_name: displayName,
        username,
        bio,
        skills,
        github_url: githubUrl,
        twitter_url: twitterUrl,
        website_url: websiteUrl,
        profile_slug: profileSlug || undefined,
      });
      await apiPatch('/auth/me', { display_name: displayName, username });
      setMessage({ type: 'success', text: 'Profile updated successfully' });
    } catch (err) {
      setMessage({ type: 'error', text: (err as Error).message || 'Failed to update profile' });
    } finally {
      setSaving(false);
    }
  }

  // ─── Skills tag input ─────────────────────────────────────────
  function addSkill() {
    const s = skillsInput.trim();
    if (s && !skills.includes(s)) {
      setSkills([...skills, s]);
    }
    setSkillsInput('');
  }

  // ─── CP accounts ──────────────────────────────────────────────
  async function handleLinkCp() {
    setSaving(true);
    setMessage(null);
    try {
      const { message: msg } = await apiPost<{ message: string }>('/profile/cp-accounts', {
        platform: newCpPlatform,
        handle: newCpHandle,
      });
      setMessage({ type: 'success', text: msg });
      setNewCpHandle('');
      loadProfile();
    } catch (err) {
      setMessage({ type: 'error', text: (err as Error).message || 'Failed to link account' });
    } finally {
      setSaving(false);
    }
  }

  async function handleSyncCp(platform: CpAccount['platform']) {
    setSaving(true);
    setMessage(null);
    try {
      const { message: msg } = await apiPost<{ message: string }>(`/profile/cp-accounts/${platform}/sync`, {});
      setMessage({ type: 'success', text: msg });
      loadProfile();
    } catch (err) {
      setMessage({ type: 'error', text: (err as Error).message || 'Failed to sync' });
    } finally {
      setSaving(false);
    }
  }

  async function handleUnlinkCp(platform: CpAccount['platform']) {
    setSaving(true);
    setMessage(null);
    try {
      await apiDelete(`/profile/cp-accounts/${platform}`);
      setMessage({ type: 'success', text: 'Account unlinked' });
      loadProfile();
    } catch (err) {
      setMessage({ type: 'error', text: (err as Error).message || 'Failed to unlink' });
    } finally {
      setSaving(false);
    }
  }

  // ─── Portfolio ────────────────────────────────────────────────
  async function handleAddPortfolio() {
    setSaving(true);
    setMessage(null);
    try {
      const { message: msg } = await apiPost<{ message: string }>('/profile/portfolio', {
        type: newPortfolio.type,
        title: newPortfolio.title,
        description: newPortfolio.description,
        url: newPortfolio.url,
      });
      setMessage({ type: 'success', text: msg });
      setNewPortfolio({ type: 'room', title: '', description: '', url: '' });
      loadProfile();
    } catch (err) {
      setMessage({ type: 'error', text: (err as Error).message || 'Failed to add item' });
    } finally {
      setSaving(false);
    }
  }

  async function handleDeletePortfolio(id: string) {
    setSaving(true);
    setMessage(null);
    try {
      await apiDelete(`/profile/portfolio/${id}`);
      setMessage({ type: 'success', text: 'Item deleted' });
      loadProfile();
    } catch (err) {
      setMessage({ type: 'error', text: (err as Error).message || 'Failed to delete item' });
    } finally {
      setSaving(false);
    }
  }

  // ─── Data export / delete ─────────────────────────────────────
  async function handleDataExport() {
    try {
      const data = await apiGet('/auth/me/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'kodepad-data-export.json';
      a.click();
      URL.revokeObjectURL(url);
      setMessage({ type: 'success', text: 'Data exported successfully' });
    } catch (err) {
      setMessage({ type: 'error', text: (err as Error).message || 'Failed to export data' });
    }
  }

  async function handleDeleteAccount() {
    setDeleting(true);
    try {
      await apiDelete('/auth/me');
      navigate('/');
    } catch (err) {
      setMessage({ type: 'error', text: (err as Error).message || 'Failed to delete account' });
      setDeleting(false);
      setShowDeleteConfirm(false);
    }
  }

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="skeleton h-8 w-48" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg px-4 py-10">
      {/* ── Header ── */}
      <div className="mb-8 flex items-center gap-4">
        {user?.imageUrl ? (
          <img
            src={user.imageUrl}
            alt="Avatar"
            className="h-14 w-14 rounded-2xl border border-surface-700/60 object-cover"
          />
        ) : (
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-surface-800/60 border border-surface-700/60">
            <span className="text-lg font-semibold text-surface-400">
              {(user?.fullName ?? 'U')[0]}
            </span>
          </div>
        )}
        <div className="flex-1 min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-white truncate">
            {user?.fullName ?? 'User'}
          </h1>
          <p className="text-sm text-surface-500 truncate">
            {user?.primaryEmailAddress?.emailAddress ?? ''}
          </p>
          {profileSlug && (
            <Link to={`/@${profileSlug}`} className="text-xs text-brand-400 hover:text-brand-300 transition-colors">
              View public profile → /@{profileSlug}
            </Link>
          )}
        </div>
      </div>

      {/* ── Message ── */}
      {message && (
        <div className={`mb-5 rounded-xl border px-4 py-3 text-sm ${
          message.type === 'success'
            ? 'border-success/20 bg-success/5 text-success'
            : 'border-error/20 bg-error/5 text-error'
        }`}>
          {message.text}
        </div>
      )}

      {/* ── Edit Profile ── */}
      <div className="mb-6 rounded-2xl border border-surface-800/60 bg-surface-900/60 p-5">
        <h2 className="mb-4 text-sm font-semibold text-white">Edit Profile</h2>
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-surface-400">Display Name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full rounded-xl border border-surface-700/60 bg-surface-800/60 px-3.5 py-2 text-sm text-white placeholder-surface-500 outline-none transition-colors focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/30"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-surface-400">Username (slug)</label>
              <input
                type="text"
                value={profileSlug}
                onChange={(e) => setProfileSlug(e.target.value)}
                placeholder="your-handle"
                className="w-full rounded-xl border border-surface-700/60 bg-surface-800/60 px-3.5 py-2 text-sm text-white placeholder-surface-500 outline-none transition-colors focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/30"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-surface-400">Bio</label>
            <textarea
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              rows={3}
              placeholder="Tell others about yourself..."
              className="w-full rounded-xl border border-surface-700/60 bg-surface-800/60 px-3.5 py-2 text-sm text-white placeholder:text-surface-500 outline-none transition-colors focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/30"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-surface-400">Skills</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={skillsInput}
                onChange={(e) => setSkillsInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSkill(); } }}
                placeholder="e.g., Python, React, Go"
                className="flex-1 rounded-xl border border-surface-700/60 bg-surface-800/60 px-3.5 py-2 text-sm text-white placeholder:text-surface-500 outline-none transition-colors focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/30"
              />
              <button
                type="button"
                onClick={addSkill}
                className="rounded-xl bg-surface-800/80 px-4 py-2 text-xs font-medium text-surface-300 hover:bg-surface-700/80 hover:text-white transition-colors"
              >
                Add
              </button>
            </div>
            {skills.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {skills.map((s) => (
                  <span
                    key={s}
                    className="px-2 py-0.5 text-xs rounded-full bg-brand-500/10 text-brand-400 border border-brand-500/20 flex items-center gap-1"
                  >
                    {s}
                    <button
                      type="button"
                      onClick={() => setSkills(skills.filter((x) => x !== s))}
                      className="text-brand-400/60 hover:text-brand-200"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-surface-400">GitHub URL</label>
              <input
                type="url"
                value={githubUrl}
                onChange={(e) => setGithubUrl(e.target.value)}
                placeholder="https://github.com/..."
                className="w-full rounded-xl border border-surface-700/60 bg-surface-800/60 px-3.5 py-2 text-sm text-white placeholder:text-surface-500 outline-none transition-colors focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/30"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-surface-400">Twitter/X URL</label>
              <input
                type="url"
                value={twitterUrl}
                onChange={(e) => setTwitterUrl(e.target.value)}
                placeholder="https://twitter.com/..."
                className="w-full rounded-xl border border-surface-700/60 bg-surface-800/60 px-3.5 py-2 text-sm text-white placeholder:text-surface-500 outline-none transition-colors focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/30"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-surface-400">Website URL</label>
              <input
                type="url"
                value={websiteUrl}
                onChange={(e) => setWebsiteUrl(e.target.value)}
                placeholder="https://my-site.com"
                className="w-full rounded-xl border border-surface-700/60 bg-surface-800/60 px-3.5 py-2 text-sm text-white placeholder:text-surface-500 outline-none transition-colors focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/30"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-500 disabled:opacity-50 transition-all active:scale-[0.98]"
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </form>
      </div>

      {/* ── CP Accounts ── */}
      <div className="mb-6 rounded-2xl border border-surface-800/60 bg-surface-900/60 p-5">
        <h2 className="mb-4 text-sm font-semibold text-white">Competitive Programming</h2>

        {/* Link form */}
        <div className="flex flex-col sm:flex-row gap-2 mb-4">
          <select
            value={newCpPlatform}
            onChange={(e) => setNewCpPlatform(e.target.value as CpAccount['platform'])}
            className="rounded-xl border border-surface-700/60 bg-surface-800/60 px-3 py-2 text-sm text-white outline-none focus:border-brand-500/50"
          >
            <option value="codeforces">Codeforces</option>
            <option value="leetcode">LeetCode</option>
            <option value="codechef">CodeChef</option>
          </select>
          <input
            type="text"
            value={newCpHandle}
            onChange={(e) => setNewCpHandle(e.target.value)}
            placeholder="Your handle"
            className="flex-1 rounded-xl border border-surface-700/60 bg-surface-800/60 px-3.5 py-2 text-sm text-white placeholder:text-surface-500 outline-none transition-colors focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/30"
          />
          <button
            type="button"
            onClick={handleLinkCp}
            disabled={saving || !newCpHandle}
            className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-500 disabled:opacity-50 transition-colors"
          >
            Link
          </button>
        </div>

        {cpAccounts.length === 0 ? (
          <p className="text-sm text-surface-500">No CP accounts linked yet.</p>
        ) : (
          <div className="space-y-3">
            {cpAccounts.map((acc) => (
              <div key={acc.id} className="flex items-center justify-between p-3 rounded-lg bg-surface-800/60 border border-surface-700/60">
                <div className="min-w-0">
                  <p className="font-medium text-white">{acc.platform} @{acc.handle}</p>
                  <p className="text-xs text-surface-500">
                    {acc.rating !== null && <span className="text-warning mr-2">Rating: {acc.rating}</span>}
                    {acc.max_rating !== null && <span className="text-warning mr-2">Max: {acc.max_rating}</span>}
                    {acc.solved_count !== null && <span className="text-success mr-2">Solved: {acc.solved_count}</span>}
                    {acc.verified ? <span className="text-success">✓ Verified</span> : <span className="text-surface-500">Not verified</span>}
                  </p>
                </div>
                <div className="flex gap-2 flex-shrink-0">
                  <button
                    onClick={() => handleSyncCp(acc.platform)}
                    disabled={saving}
                    className="px-3 py-1.5 text-xs font-medium bg-surface-700/60 text-surface-200 hover:bg-surface-700 rounded-lg transition-colors"
                  >
                    Sync
                  </button>
                  <button
                    onClick={() => handleUnlinkCp(acc.platform)}
                    disabled={saving}
                    className="px-3 py-1.5 text-xs font-medium text-error bg-error/10 hover:bg-error/20 rounded-lg transition-colors"
                  >
                    Unlink
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Portfolio ── */}
      <div className="mb-6 rounded-2xl border border-surface-800/60 bg-surface-900/60 p-5">
        <h2 className="mb-4 text-sm font-semibold text-white">Portfolio ({portfolio.length}/5)</h2>

        {portfolio.length < 5 && (
          <div className="space-y-3 mb-4">
            <div className="flex gap-2">
              <select
                value={newPortfolio.type}
                onChange={(e) => setNewPortfolio({ ...newPortfolio, type: e.target.value as PortfolioItem['type'] })}
                className="rounded-xl border border-surface-700/60 bg-surface-800/60 px-3 py-2 text-sm text-white outline-none"
              >
                <option value="room">Room</option>
                <option value="repo">Repo</option>
                <option value="external">External</option>
              </select>
              <input
                type="text"
                value={newPortfolio.title}
                onChange={(e) => setNewPortfolio({ ...newPortfolio, title: e.target.value })}
                placeholder="Title"
                className="flex-1 rounded-xl border border-surface-700/60 bg-surface-800/60 px-3.5 py-2 text-sm text-white placeholder:text-surface-500 outline-none focus:border-brand-500/50"
              />
            </div>
            <input
              type="url"
              value={newPortfolio.url}
              onChange={(e) => setNewPortfolio({ ...newPortfolio, url: e.target.value })}
              placeholder="URL or room nanoid"
              className="w-full rounded-xl border border-surface-700/60 bg-surface-800/60 px-3.5 py-2 text-sm text-white placeholder:text-surface-500 outline-none focus:border-brand-500/50"
            />
            <input
              type="text"
              value={newPortfolio.description}
              onChange={(e) => setNewPortfolio({ ...newPortfolio, description: e.target.value })}
              placeholder="Description"
              className="w-full rounded-xl border border-surface-700/60 bg-surface-800/60 px-3.5 py-2 text-sm text-white placeholder:text-surface-500 outline-none focus:border-brand-500/50"
            />
            <button
              type="button"
              onClick={handleAddPortfolio}
              disabled={saving || !newPortfolio.title || !newPortfolio.url}
              className="w-full rounded-xl bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-500 disabled:opacity-50 transition-colors"
            >
              Add Item
            </button>
          </div>
        )}

        {portfolio.length === 0 ? (
          <p className="text-sm text-surface-500">No portfolio items pinned.</p>
        ) : (
          <div className="space-y-2">
            {portfolio.map((item) => (
              <div key={item.id} className="flex items-center justify-between p-3 rounded-lg bg-surface-800/60 border border-surface-700/60">
                <div className="min-w-0">
                  <p className="font-medium text-white truncate">{item.title}</p>
                  <p className="text-xs text-surface-500 truncate">
                    <span className="capitalize mr-1">{item.type}</span>
                    {item.description}
                  </p>
                </div>
                <button
                  onClick={() => handleDeletePortfolio(item.id)}
                  disabled={saving}
                  className="px-3 py-1.5 text-xs font-medium text-error bg-error/10 hover:bg-error/20 rounded-lg transition-colors flex-shrink-0"
                >
                  Delete
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── College Verification ── */}
      <div className="mb-6">
        <CollegeVerification onStatusChange={(s) => setVerifiedCollege(
          s?.isVerified && s.college ? { id: s.college.id, name: s.college.name } : null
        )} />
      </div>

      {/* ── My College (Leaderboard + Events) ── */}
      {verifiedCollege && (
        <div className="mb-6 space-y-6">
          <div className="rounded-2xl border border-surface-800/60 bg-surface-900/60 p-5">
            <div className="mb-4 flex items-center gap-2">
              <span className="text-lg">🎓</span>
              <h2 className="text-sm font-semibold text-white">My College — {verifiedCollege.name}</h2>
            </div>
            <CollegeLeaderboard collegeId={verifiedCollege.id} />
          </div>
          <div className="rounded-2xl border border-surface-800/60 bg-surface-900/60 p-5">
            <CollegeEvents collegeId={verifiedCollege.id} />
          </div>
        </div>
      )}

      {/* ── Data Export ── */}
      <div className="mb-6 rounded-2xl border border-surface-800/60 bg-surface-900/60 p-5">
        <h2 className="mb-2 text-sm font-semibold text-white">Data Export</h2>
        <p className="mb-4 text-xs leading-relaxed text-surface-500">
          Download all your Kodepad data as a JSON file.
        </p>
        <button
          type="button"
          onClick={handleDataExport}
          className="rounded-xl bg-surface-800/80 px-4 py-2 text-xs font-medium text-surface-300 hover:bg-surface-700/80 hover:text-white transition-colors"
        >
          Export My Data
        </button>
      </div>

      {/* ── Danger Zone ── */}
      <div className="rounded-2xl border border-error/15 bg-error/[0.02] p-5">
        <h2 className="mb-2 text-sm font-semibold text-error">Danger Zone</h2>
        <p className="mb-4 text-xs leading-relaxed text-surface-500">
          Permanently delete your account and all associated data. This action cannot be undone.
        </p>

        {!showDeleteConfirm ? (
          <button
            type="button"
            onClick={() => setShowDeleteConfirm(true)}
            className="rounded-xl bg-error/10 border border-error/20 px-4 py-2 text-xs font-medium text-error hover:bg-error/20 transition-colors"
          >
            Delete Account
          </button>
        ) : (
          <div className="space-y-3">
            <p className="text-xs leading-relaxed text-error">
              Are you sure? This will permanently delete all your rooms, messages, and data.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleDeleteAccount}
                disabled={deleting}
                className="flex items-center gap-1.5 rounded-xl bg-error px-4 py-2 text-xs font-semibold text-white hover:bg-error/80 disabled:opacity-50 transition-all"
              >
                {deleting ? 'Deleting...' : 'Yes, Delete Everything'}
              </button>
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                className="rounded-xl bg-surface-800/80 px-4 py-2 text-xs font-medium text-surface-300 hover:bg-surface-700/80 hover:text-white transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}