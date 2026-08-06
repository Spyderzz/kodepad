import { useState, useEffect } from 'react';
import { useAuth, useUser } from '@clerk/clerk-react';
import { useNavigate } from 'react-router-dom';
import { apiPatch, apiDelete, apiGet } from '../services/api';
import { CollegeVerification } from '../components/room/CollegeVerification';
import { CollegeLeaderboard } from '../components/room/CollegeLeaderboard';
import { CollegeEvents } from '../components/room/CollegeEvents';

export default function ProfilePage() {
  const { isSignedIn, isLoaded } = useAuth();
  const { user } = useUser();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [verifiedCollege, setVerifiedCollege] = useState<{ id: string; name: string } | null>(null);

  useEffect(() => {
    if (isLoaded && !isSignedIn) {
      navigate('/sign-in');
      return;
    }
    if (user) {
      setDisplayName(user.fullName ?? '');
      setUsername(user.username ?? '');
    }
    setLoading(false);
  }, [isLoaded, isSignedIn, user, navigate]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      await apiPatch('/auth/me', { display_name: displayName, username });
      setMessage({ type: 'success', text: 'Profile updated successfully' });
    } catch (err) {
      setMessage({ type: 'error', text: (err as Error).message || 'Failed to update profile' });
    } finally {
      setSaving(false);
    }
  }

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
        <div>
          <h1 className="text-xl font-bold tracking-tight text-white">
            {user?.fullName ?? 'User'}
          </h1>
          <p className="text-sm text-surface-500">
            {user?.primaryEmailAddress?.emailAddress ?? ''}
          </p>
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
          <div>
            <label className="mb-1.5 block text-xs font-medium text-surface-400">
              Display Name
            </label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-xl border border-surface-700/60 bg-surface-800/60 px-3.5 py-2 text-sm text-white placeholder-surface-500 outline-none transition-colors focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/30"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-surface-400">
              Username
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded-xl border border-surface-700/60 bg-surface-800/60 px-3.5 py-2 text-sm text-white placeholder-surface-500 outline-none transition-colors focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/30"
            />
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
