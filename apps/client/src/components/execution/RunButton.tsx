/**
 * RunButton — Run code button with loading spinner during execution.
 */

interface RunButtonProps {
  onRun: () => void;
  isRunning: boolean;
  disabled?: boolean;
}

export function RunButton({ onRun, isRunning, disabled }: RunButtonProps) {
  return (
    <button
      type="button"
      onClick={onRun}
      disabled={isRunning || disabled}
      className={`group relative inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
        isRunning
          ? 'bg-execute-700/40 text-execute-300 cursor-wait'
          : 'bg-execute-600 text-white hover:bg-execute-500 active:scale-[0.95]'
      } disabled:opacity-60`}
    >
      {isRunning ? (
        <>
          <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 16 16" fill="none">
            <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="2" opacity="0.3" />
            <path d="M14 8a6 6 0 00-6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <span>Running...</span>
        </>
      ) : (
        <>
          <svg className="h-3.5 w-3.5" viewBox="0 0 12 12" fill="none">
            <path d="M3 1.5v9l7-4.5L3 1.5z" fill="currentColor" />
          </svg>
          <span>Run</span>
        </>
      )}

      {/* Tooltip */}
      <span className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-surface-800/90 px-2.5 py-1 text-[10px] text-surface-300 opacity-0 shadow-lg backdrop-blur-sm transition-opacity group-hover:opacity-100">
        {isRunning ? 'Executing...' : disabled ? 'Sign in to run code' : 'Run (Ctrl+Enter)'}
      </span>
    </button>
  );
}
