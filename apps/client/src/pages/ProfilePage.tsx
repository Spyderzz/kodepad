import { useState, useEffect } from 'react';
import { useAuth, useUser } from '@clerk/clerk-react';
import { useNavigate } from 'react-router-dom';
import { apiPatch, apiDelete, apiGet } from '../services/api';
import { CollegeVerification } from '../components/room/CollegeVerification';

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
      // Sign out will be handled by Clerk's session invalidation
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
        <div className="h-8 w-48 animate-pulse rounded bg-surface-800" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg px-4 py-12">
      <h1 className="mb-6 text-2xl font-bold text-white">Profile</h1>

      <div className="mb-6 flex items-center gap-4">
        {user?.imageUrl && (
          <img
            src={user.imageUrl}
            alt="Avatar"
            className="h-16 w-16 rounded-full"
          />
        )}
        <div>
          <p className="text-lg font-medium text-white">
            {user?.fullName ?? 'User'}
          </p>
          <p className="text-sm text-surface-400">
            {user?.primaryEmailAddress?.emailAddress ?? ''}
          </p>
        </div>
      </div>

      {message && (
        <div className={`mb-4 rounded-lg p-3 text-sm ${
          message.type === 'success' ? 'bg-green-900/20 text-green-400' : 'bg-red-900/20 text-red-400'
        }`}>
          {message.text}
        </div>
      )}

      <form onSubmit={handleSave} className="mb-8 space-y-4">
        <div>
          <label className="mb-1.5 block text-sm font-medium text-surface-300">
            Display Name
          </label>
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="w-full rounded-lg border border-surface-700 bg-surface-900 px-3 py-2 text-white placeholder-surface-500 focus:border-brand-500 focus:outline-none transition-colors"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-sm font-medium text-surface-300">
            Username
          </label>
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="w-full rounded-lg border border-surface-700 bg-surface-900 px-3 py-2 text-white placeholder-surface-500 focus:border-brand-500 focus:outline-none transition-colors"
          />
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-lg bg-brand-600 px-4 py-2 font-medium text-white hover:bg-brand-500 disabled:opacity-50 transition-colors"
        >
          {saving ? 'Saving...' : 'Save Changes'}
        </button>
      </form>

      {/* College Verification */}
      <div className="mb-8">
        <CollegeVerification />
      </div>

      {/* Data Export */}
      <div className="mb-8 rounded-lg border border-surface-800 p-4">
        <h2 className="mb-2 text-sm font-medium text-white">Data Export</h2>
        <p className="mb-3 text-xs text-surface-400">
          Download all your Kodepad data as a JSON file.
        </p>
        <button
          type="button"
          onClick={handleDataExport}
          className="rounded bg-surface-800 px-3 py-1.5 text-xs text-surface-300 hover:bg-surface-700 hover:text-white transition-colors"
        >
          Export My Data
        </button>
      </div>

      {/* Danger Zone */}
      <div className="rounded-lg border border-red-900/50 p-4">
        <h2 className="mb-2 text-sm font-medium text-red-400">Danger Zone</h2>
        <p className="mb-3 text-xs text-surface-400">
          Permanently delete your account and all associated data. This action cannot be undone.
        </p>

        {!showDeleteConfirm ? (
          <button
            type="button"
            onClick={() => setShowDeleteConfirm(true)}
            className="rounded bg-red-900/30 px-3 py-1.5 text-xs text-red-400 hover:bg-red-900/50 transition-colors"
          >
            Delete Account
          </button>
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-red-400">
              Are you sure? This will delete all your rooms, messages, and data.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleDeleteAccount}
                disabled={deleting}
                className="rounded bg-red-600 px-3 py-1.5 text-xs text-white hover:bg-red-500 disabled:opacity-50 transition-colors"
              >
                {deleting ? 'Deleting...' : 'Yes, Delete Everything'}
              </button>
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                className="rounded bg-surface-800 px-3 py-1.5 text-xs text-surface-300 hover:bg-surface-700 transition-colors"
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
