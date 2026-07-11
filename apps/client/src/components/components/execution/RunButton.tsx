/**
 * RunButton — Run code button for the editor toolbar.
 * Shows loading spinner while executing, disabled during execution.
 */

interface RunButtonProps {
  onRun: () => void;
  isRunning: boolean;
  disabled?: boolean;
}

export default function RunButton({ onRun, isRunning, disabled }: RunButtonProps) {
  return (
    <button
      type="button"
      onClick={onRun}
      disabled={isRunning || disabled}
      className={`group relative flex items-center gap-1.5 rounded px-3 py-1 text-xs font-medium transition-colors ${
        isRunning
          ? 'bg-brand-700/50 text-brand-200 cursor-wait'
          : 'bg-brand-600 text-white hover:bg-brand-500'
      } disabled:opacity-70`}
    >
      {isRunning ? (
        <>
          {/* Spinner */}
          <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 16 16" fill="none">
            <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="2" opacity="0.3" />
            <path d="M14 8a6 6 0 00-6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <span>Running...</span>
        </>
      ) : (
        <>
          {/* Play icon */}
          <svg className="h-3.5 w-3.5" viewBox="0 0 12 12" fill="none">
            <path d="M3 1.5v9l7-4.5L3 1.5z" fill="currentColor" />
          </svg>
          <span>Run</span>
        </>
      )}

      {/* Tooltip on hover */}
      <span className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-surface-800 px-2 py-1 text-xs text-surface-300 opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
        {isRunning ? 'Executing code...' : 'Run code (Ctrl+Enter)'}
      </span>
    </button>
  );
}
