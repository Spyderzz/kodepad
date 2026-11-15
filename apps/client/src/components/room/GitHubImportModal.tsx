import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@clerk/clerk-react';
import { apiPost } from '../../services/api';

interface GitHubImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  roomNanoid?: string; // If provided, imports into existing room; if not, creates a new room & imports
}

const LANGUAGES = [
  { value: 'python', label: 'Python' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'rust', label: 'Rust' },
  { value: 'go', label: 'Go' },
  { value: 'cpp', label: 'C++' },
  { value: 'java', label: 'Java' },
];

export function GitHubImportModal({ isOpen, onClose, roomNanoid }: GitHubImportModalProps) {
  const navigate = useNavigate();
  const { isSignedIn } = useAuth();
  const [repoUrl, setRepoUrl] = useState('');
  const [branch, setBranch] = useState('main');
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState('python');
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  // Auto-generate title from repo name when repoUrl changes
  const handleRepoUrlChange = (val: string) => {
    setRepoUrl(val);
    const cleaned = val.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, '');
    const parts = cleaned.split('/');
    if (parts.length >= 2 && !title) {
      setTitle(parts[1] || parts[0]);
    }
  };

  async function handleImport(e: React.FormEvent) {
    e.preventDefault();
    if (!repoUrl.trim()) return;

    if (!isSignedIn) {
      navigate('/sign-in');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      let targetNanoid = roomNanoid;

      // If not already inside a room, create one first
      if (!targetNanoid) {
        setStatusMessage('Initializing workspace environment...');
        const roomTitle = title.trim() || repoUrl.split('/').pop() || 'Imported Repo';
        const roomData = await apiPost<{ nanoid: string }>('/rooms', {
          title: roomTitle,
          room_type: 'public',
          description: `Imported from GitHub: ${repoUrl}`,
          language,
        });
        targetNanoid = roomData.nanoid;
      }

      setStatusMessage('Cloning repository tree via GitHub API...');
      await apiPost<{ file_count: number }>(`/github/rooms/${targetNanoid}/import`, {
        repo_url: repoUrl.trim(),
        branch: branch.trim() || undefined,
      });

      setStatusMessage('Mounting Virtual File System (VFS)...');
      setTimeout(() => {
        onClose();
        navigate(`/room/${targetNanoid}`);
      }, 500);
    } catch (err) {
      setError((err as Error).message || 'Failed to import repository');
      setLoading(false);
      setStatusMessage(null);
    }
  }

  async function handleQuickScratchpad() {
    if (!isSignedIn) {
      navigate('/sign-in');
      return;
    }
    setLoading(true);
    setError(null);
    setStatusMessage('Creating clean sandbox workspace...');
    try {
      const roomData = await apiPost<{ nanoid: string }>('/rooms', {
        title: `${language.toUpperCase()} Scratchpad`,
        room_type: 'public',
        description: 'Instant collaborative coding workspace',
        language,
      });
      onClose();
      navigate(`/room/${roomData.nanoid}`);
    } catch (err) {
      setError((err as Error).message || 'Failed to create scratchpad');
      setLoading(false);
      setStatusMessage(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-surface-950/80 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      {/* Modal Dialog */}
      <div className="relative w-full max-w-lg rounded-xl border border-surface-800 bg-surface-900 p-6 shadow-2xl transition-all">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-surface-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-surface-700 bg-surface-800 text-surface-200">
              <svg className="h-5 w-5" viewBox="0 0 16 16" fill="currentColor">
                <path fillRule="evenodd" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
              </svg>
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">
                {roomNanoid ? 'Import GitHub Repo to Room' : 'Connect GitHub Repo & Edit'}
              </h2>
              <p className="text-xs text-surface-400">
                Load code into Monaco editor, sync with Yjs CRDT, and execute in Judge0.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-surface-400 hover:bg-surface-800 hover:text-white transition-colors"
          >
            <svg className="h-4 w-4" viewBox="0 0 16 16" fill="none">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleImport} className="mt-4 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-surface-300">
              Repository URL or Shorthand <span className="text-red-400">*</span>
            </label>
            <input
              type="text"
              value={repoUrl}
              onChange={(e) => handleRepoUrlChange(e.target.value)}
              placeholder="e.g. facebook/react or https://github.com/expressjs/express"
              required
              disabled={loading}
              className="w-full rounded-lg border border-surface-700 bg-surface-950 px-3 py-2 text-sm text-white placeholder-surface-500 outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500/30 disabled:opacity-50"
            />
            <p className="mt-1 text-[11px] text-surface-500">
              Accepts public repositories. Submodules and binaries are filtered automatically.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-surface-300">
                Branch (Optional)
              </label>
              <input
                type="text"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder="main"
                disabled={loading}
                className="w-full rounded-lg border border-surface-700 bg-surface-950 px-3 py-2 text-sm text-white placeholder-surface-500 outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500/30 disabled:opacity-50"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-surface-300">
                Primary Language
              </label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                disabled={loading}
                className="w-full rounded-lg border border-surface-700 bg-surface-950 px-3 py-2 text-sm text-white outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500/30 disabled:opacity-50"
              >
                {LANGUAGES.map((l) => (
                  <option key={l.value} value={l.value}>{l.label}</option>
                ))}
              </select>
            </div>
          </div>

          {!roomNanoid && (
            <div>
              <label className="mb-1 block text-xs font-medium text-surface-300">
                Workspace Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="My Project Workspace"
                disabled={loading}
                className="w-full rounded-lg border border-surface-700 bg-surface-950 px-3 py-2 text-sm text-white placeholder-surface-500 outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500/30 disabled:opacity-50"
              />
            </div>
          )}

          {/* Progress / Status */}
          {statusMessage && (
            <div className="flex items-center gap-2 rounded-lg border border-brand-500/20 bg-brand-500/5 px-3 py-2 text-xs text-brand-300">
              <svg className="h-4 w-4 animate-spin text-brand-400" viewBox="0 0 16 16" fill="none">
                <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="2" opacity="0.25" />
                <path d="M14 8a6 6 0 00-6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
              <span>{statusMessage}</span>
            </div>
          )}

          {/* Error Message */}
          {error && (
            <div className="rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-2 text-xs text-red-400">
              {error}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center gap-2 pt-2">
            <button
              type="submit"
              disabled={loading || !repoUrl.trim()}
              className="flex-1 flex items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-xs font-medium text-white hover:bg-brand-500 disabled:opacity-50 transition-colors"
            >
              {loading ? 'Importing Repository...' : 'Clone & Open in Editor'}
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="rounded-lg border border-surface-700 px-4 py-2.5 text-xs font-medium text-surface-400 hover:bg-surface-800 hover:text-white transition-colors"
            >
              Cancel
            </button>
          </div>
        </form>

        {/* Alternative: Instant Clean Scratchpad */}
        {!roomNanoid && (
          <div className="mt-4 border-t border-surface-800 pt-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-surface-400">Need a quick blank sandbox instead?</span>
              <button
                type="button"
                onClick={handleQuickScratchpad}
                disabled={loading}
                className="font-medium text-brand-400 hover:text-brand-300 underline underline-offset-2 transition-colors"
              >
                Open Instant Playground →
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
