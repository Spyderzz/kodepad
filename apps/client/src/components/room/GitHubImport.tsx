/**
 * GitHubImport — Import a public GitHub repo into a room.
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
    <div className="rounded border border-surface-800 bg-surface-900 p-3">
      <h4 className="mb-2 text-xs font-medium text-white">Import from GitHub</h4>
      <form onSubmit={handleImport} className="space-y-2">
        <input
          value={repoUrl}
          onChange={(e) => setRepoUrl(e.target.value)}
          placeholder="facebook/react or full URL"
          className="w-full rounded bg-surface-800 px-2.5 py-1.5 text-xs text-white placeholder-surface-500 outline-none focus:ring-1 focus:ring-brand-500"
        />
        <button
          type="submit"
          disabled={loading || !repoUrl.trim()}
          className="w-full rounded bg-surface-700 py-1.5 text-xs font-medium text-white hover:bg-surface-600 disabled:opacity-50 transition-colors"
        >
          {loading ? 'Importing...' : 'Import Repository'}
        </button>
      </form>

      {result && (
        <p className="mt-2 text-xs text-green-400">
          Imported {result.file_count} files
        </p>
      )}
      {error && (
        <p className="mt-2 text-xs text-red-400">{error}</p>
      )}
    </div>
  );
}
