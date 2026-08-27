import type { ShowcaseAnnotation } from '@kodepad/shared';

function formatTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

interface AnnotationsSidebarProps {
  annotations: ShowcaseAnnotation[];
  currentTimestamp: number;
  isOwner: boolean;
  onJumpTo: (timestamp: number) => void;
  onDelete?: (annotationId: string) => void;
}

export function AnnotationsSidebar({
  annotations,
  currentTimestamp,
  isOwner,
  onJumpTo,
  onDelete,
}: AnnotationsSidebarProps) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-10 items-center border-b border-surface-800/60 px-3">
        <span className="text-xs font-semibold text-surface-300">Annotations</span>
        <span className="ml-2 text-xs text-surface-600">({annotations.length})</span>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        {annotations.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-surface-600">
            No annotations yet.
            {isOwner ? ' Add steps to guide viewers.' : ''}
          </p>
        ) : (
          annotations.map((ann, i) => {
            const isActive = Math.abs(ann.timestamp_offset_ms - currentTimestamp) < 1500;
            return (
              <button
                key={ann.id}
                onClick={() => onJumpTo(ann.timestamp_offset_ms)}
                className={`w-full text-left p-2.5 rounded-lg border transition-colors ${
                  isActive
                    ? 'bg-brand-500/10 border-brand-500/40'
                    : 'bg-surface-800/50 border-surface-700/50 hover:border-surface-600'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-semibold text-brand-400">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span className="text-[10px] text-surface-500 font-mono tabular-nums">
                    {formatTime(ann.timestamp_offset_ms)}
                  </span>
                </div>
                <p className="text-xs text-surface-200 font-medium">{ann.label}</p>
                {ann.markdown && (
                  <p className="mt-1 text-[11px] text-surface-500 line-clamp-3">{ann.markdown}</p>
                )}
                {isOwner && onDelete && (
                  <button
                    onClick={(e) => { e.stopPropagation(); onDelete(ann.id); }}
                    className="mt-1.5 text-[10px] text-error hover:text-error/80"
                  >
                    Delete
                  </button>
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}