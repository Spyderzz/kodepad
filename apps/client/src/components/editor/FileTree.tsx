/**
 * FileTree — Collapsible file tree sidebar for multi-file rooms.
 * States: loading, empty, populated, creating, error.
 */
import { useState } from 'react';

interface FileTreeProps {
  files: Array<{ path: string; language: string; dirty?: boolean }>;
  currentFile: string | null;
  onFileSelect: (path: string) => void;
  onFileCreate: (path: string) => Promise<void>;
  onFileDelete: (path: string) => Promise<void>;
  collapsed?: boolean;
  onToggle?: () => void;
  readOnly?: boolean;
}

export function FileTree({
  files, currentFile, onFileSelect, onFileCreate, onFileDelete,
  collapsed, onToggle, readOnly = false,
}: FileTreeProps) {
  const [creating, setCreating] = useState(false);
  const [newPath, setNewPath] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function handleCreate() {
    if (!newPath.trim()) return;
    setError(null);
    try {
      await onFileCreate(newPath.trim());
      setNewPath('');
      setCreating(false);
    } catch (err) {
      setError((err as Error).message || 'Failed to create file');
    }
  }

  if (collapsed) {
    return (
      <button
        onClick={onToggle}
        className="flex h-full w-8 items-center justify-center border-r border-surface-800/60 bg-surface-950 text-surface-500 hover:text-white transition-colors"
        title="Expand file tree"
      >
        <svg className="h-4 w-4" viewBox="0 0 16 16" fill="none">
          <path d="M6 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    );
  }

  return (
    <div className="flex w-52 flex-col border-r border-surface-800/60 bg-surface-950">
      {/* Header */}
      <div className="flex h-9 items-center justify-between border-b border-surface-800/60 px-2.5">
        <span className="text-[10px] font-semibold uppercase tracking-widest text-surface-500">
          Files
        </span>
        {!readOnly && (
          <button
            onClick={() => setCreating(true)}
            className="rounded-md p-1 text-surface-500 hover:text-white hover:bg-surface-800/60 transition-colors"
            title="New file"
          >
            <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none">
              <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        )}
      </div>

      {/* File list */}
      <div className="flex-1 overflow-y-auto py-0.5">
        {/* Create input */}
        {creating && (
          <div className="px-2 pb-1 pt-1.5">
            <input
              autoFocus
              value={newPath}
              onChange={(e) => setNewPath(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCreate();
                if (e.key === 'Escape') { setCreating(false); setNewPath(''); setError(null); }
              }}
              placeholder="src/main.ts"
              className="w-full rounded-md bg-surface-800/80 px-2 py-1 text-xs text-white placeholder-surface-500 outline-none ring-1 ring-surface-700 focus:ring-brand-500/50"
            />
            {error && <p className="mt-1 px-1 text-[10px] text-error">{error}</p>}
          </div>
        )}

        {/* Empty state */}
        {files.length === 0 && !creating && (
          <div className="flex h-full items-center justify-center p-4">
            <p className="text-center text-[10px] text-surface-600">No files yet</p>
          </div>
        )}

        {/* Files */}
        {files.map((file) => {
          const isActive = file.path === currentFile;
          const ext = file.path.split('.').pop() ?? '';
          return (
            <div
              key={file.path}
              className={`group mx-1 flex items-center gap-1.5 rounded-md px-2.5 py-1.5 cursor-pointer transition-colors ${
                isActive
                  ? 'bg-brand-500/10 text-white'
                  : 'text-surface-400 hover:bg-surface-800/40 hover:text-surface-200'
              }`}
              onClick={() => onFileSelect(file.path)}
            >
              <FileIcon ext={ext} />
              <span className="flex-1 truncate text-xs">{file.path.split('/').pop()}</span>
              {file.dirty && <span className="shrink-0 text-[9px] text-warning">●</span>}
              {!readOnly && (
                <button
                  onClick={(e) => { e.stopPropagation(); onFileDelete(file.path); }}
                  className="shrink-0 rounded p-0.5 opacity-0 group-hover:opacity-100 hover:bg-surface-700/60 transition-all"
                  title="Delete file"
                >
                  <svg className="h-3 w-3" viewBox="0 0 12 12" fill="none">
                    <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function FileIcon({ ext }: { ext: string }) {
  const colorMap: Record<string, string> = {
    ts: 'text-blue-400', tsx: 'text-blue-400',
    js: 'text-yellow-400', jsx: 'text-yellow-400',
    py: 'text-green-400', rs: 'text-orange-400',
    go: 'text-cyan-400', java: 'text-red-400',
    rb: 'text-red-400', php: 'text-purple-400',
    cs: 'text-green-400', cpp: 'text-blue-400',
    json: 'text-yellow-300', md: 'text-blue-300',
    html: 'text-orange-400', css: 'text-pink-400',
  };
  return (
    <svg className={`h-3.5 w-3.5 shrink-0 ${colorMap[ext] ?? 'text-surface-500'}`} viewBox="0 0 16 16" fill="currentColor">
      <path d="M2 1.5V14a.5.5 0 00.5.5h11a.5.5 0 00.5-.5V4.5L10.5 1.5H2.5A.5.5 0 002 1.5z" opacity="0.3" />
      <path d="M10.5 1.5v3h3" />
      <path d="M10.5 1.5L2 1.5A.5.5 0 001.5 2v12a.5.5 0 00.5.5h12a.5.5 0 00.5-.5V4.5L10.5 1.5z" fill="none" stroke="currentColor" strokeWidth="0.5" />
    </svg>
  );
}
