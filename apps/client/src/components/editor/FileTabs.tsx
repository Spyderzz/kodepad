/**
 * FileTabs — Tab bar for open files.
 * Shows dirty indicators, close button, scrolls overflow.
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

  // Auto-scroll to the active tab
  useEffect(() => {
    if (scrollRef.current) {
      const active = scrollRef.current.querySelector('[data-active="true"]');
      if (active) active.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [currentFile]);

  if (files.length === 0) return null;

  return (
    <div ref={scrollRef} className="flex h-9 items-center overflow-x-auto border-b border-surface-800 bg-surface-950">
      {files.map((file) => {
        const isActive = file.path === currentFile;
        const filename = file.path.split('/').pop() ?? file.path;
        return (
          <div
            key={file.path}
            data-active={isActive}
            className={`group flex shrink-0 items-center gap-1.5 border-r border-surface-800 px-3 py-1.5 cursor-pointer transition-colors ${
              isActive ? 'bg-surface-900 text-white border-b-2 border-b-brand-500' : 'text-surface-400 hover:bg-surface-800/50 hover:text-surface-200'
            }`}
            onClick={() => onSelect(file.path)}
          >
            <span className="text-xs">{filename}</span>
            {file.dirty && <span className="text-[10px] text-amber-400">●</span>}
            <button
              onClick={(e) => { e.stopPropagation(); onClose(file.path); }}
              className="rounded p-0.5 opacity-0 group-hover:opacity-100 hover:bg-surface-700 transition-all"
            >
              <svg className="h-3 w-3" viewBox="0 0 16 16" fill="none">
                <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        );
      })}
    </div>
  );
}
