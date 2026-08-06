/**
 * FileTabs — Tab bar for open files.
 * Shows dirty indicators, close button, auto-scrolls to active.
 */
import { useRef, useEffect } from 'react';

interface FileTabsProps {
  files: Array<{ path: string; language: string; dirty?: boolean }>;
  currentFile: string | null;
  onSelect: (path: string) => void;
  onClose: (path: string) => void;
}

export function FileTabs({ files, currentFile, onSelect, onClose }: FileTabsProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      const active = scrollRef.current.querySelector('[data-active="true"]');
      if (active) active.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [currentFile]);

  if (files.length === 0) return null;

  return (
    <div
      ref={scrollRef}
      className="flex h-9 items-center overflow-x-auto border-b border-surface-800/60 bg-surface-950 scrollbar-none"
    >
      {files.map((file) => {
        const isActive = file.path === currentFile;
        const filename = file.path.split('/').pop() ?? file.path;
        return (
          <div
            key={file.path}
            data-active={isActive}
            className={`group relative flex shrink-0 items-center gap-1.5 border-r border-surface-800/50 px-3 py-1.5 cursor-pointer transition-colors ${
              isActive
                ? 'bg-surface-900 text-white'
                : 'text-surface-500 hover:bg-surface-800/40 hover:text-surface-300'
            }`}
            onClick={() => onSelect(file.path)}
          >
            {/* Active indicator line */}
            {isActive && (
              <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-brand-500" />
            )}
            <span className="text-xs">{filename}</span>
            {file.dirty && <span className="text-[9px] text-warning">●</span>}
            <button
              onClick={(e) => { e.stopPropagation(); onClose(file.path); }}
              className="rounded p-0.5 opacity-0 group-hover:opacity-100 hover:bg-surface-700/60 transition-all"
            >
              <svg className="h-3 w-3" viewBox="0 0 12 12" fill="none">
                <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        );
      })}
    </div>
  );
}
