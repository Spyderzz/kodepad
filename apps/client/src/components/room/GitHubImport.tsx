/**
 * GitHubImport — Import a public GitHub repo into a room.
 * States: idle, loading, success, error.
 */
import { useState } from 'react';
import { apiPost } from '../../services/api';

interface GitHubImportProps {
  nanoid: string;
}

export function GitHubImport({ nanoid }: GitHubImportProps) {
  const [repoUrl, setRepoUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ file_count: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleImport(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const data = await apiPost<{ file_count: number }>(`/github/rooms/${nanoid}/import`, { repo_url: repoUrl });
      setResult(data);
    } catch (err) {
      setError((err as Error).message || 'Import failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-xl border border-surface-800/60 bg-surface-900/60 p-3.5">
      <div className="mb-2 flex items-center gap-2">
        <svg className="h-4 w-4 text-surface-400" viewBox="0 0 16 16" fill="currentColor">
          <path fillRule="evenodd" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
        </svg>
        <span className="text-xs font-semibold text-white">Import from GitHub</span>
      </div>

      <form onSubmit={handleImport} className="space-y-2">
        <input
          value={repoUrl}
          onChange={(e) => setRepoUrl(e.target.value)}
          placeholder="facebook/react or full URL"
          className="w-full rounded-lg border border-surface-700/60 bg-surface-800/60 px-2.5 py-1.5 text-xs text-white placeholder-surface-500 outline-none transition-colors focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/30"
        />
        <button
          type="submit"
          disabled={loading || !repoUrl.trim()}
          className="w-full rounded-lg bg-surface-700/80 py-1.5 text-xs font-medium text-white hover:bg-surface-600/80 disabled:opacity-50 transition-all active:scale-[0.97]"
        >
          {loading ? 'Importing...' : 'Import Repository'}
        </button>
      </form>

      {result && (
        <p className="mt-2.5 flex items-center gap-1.5 text-xs text-success">
          <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none">
            <path d="M13.3 4.7L6 12l-3.3-3.3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Imported {result.file_count} files
        </p>
      )}
      {error && (
        <p className="mt-2.5 text-xs text-error">{error}</p>
      )}
    </div>
  );
}
