/**
 * ExecutionPanel — Collapsible bottom panel showing code execution output.
 *
 * States:
 * - Empty: "Run your code to see output here"
 * - Loading: Pulse animation
 * - Error: Error message with retry
 * - Success: stdout, stderr, exit code, time, memory
 */

import { useState, useEffect, useRef } from 'react';
import type { ExecutionResult } from '@kodepad/shared';

interface ExecutionPanelProps {
  result: ExecutionResult | null;
  error: string | null;
  isRunning: boolean;
  onRetry?: () => void;
}

// ─── Empty State ───────────────────────────────────────────

function EmptyState() {
  return (
    <div className="flex h-full items-center justify-center">
      <div className="text-center">
        <svg className="mx-auto mb-2 h-8 w-8 text-surface-700" viewBox="0 0 24 24" fill="none">
          <path
            d="M8 16l-4-4 4-4m8 0l4 4-4 4"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M14 4l-4 16"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <p className="text-xs text-surface-500">Run your code to see output here</p>
      </div>
    </div>
  );
}

// ─── Loading State ─────────────────────────────────────────

function LoadingState() {
  return (
    <div className="h-full animate-pulse space-y-2 p-3">
      <div className="h-3 w-3/4 rounded bg-surface-800" />
      <div className="h-3 w-1/2 rounded bg-surface-800" />
      <div className="h-3 w-5/6 rounded bg-surface-800" />
      <div className="h-3 w-2/3 rounded bg-surface-800" />
    </div>
  );
}

// ─── Error State ───────────────────────────────────────────

function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex h-full items-center justify-center">
      <div className="text-center">
        <svg className="mx-auto mb-2 h-8 w-8 text-red-500" viewBox="0 0 20 20" fill="currentColor">
          <path
            fillRule="evenodd"
            d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z"
            clipRule="evenodd"
          />
        </svg>
        <p className="mb-1 text-xs text-red-400">{message}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-1 rounded bg-surface-800 px-2.5 py-1 text-xs text-surface-400 hover:bg-surface-700 hover:text-white transition-colors"
          >
            Retry
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Result Display ───────────────────────────────────────

function ResultDisplay({ result }: { result: ExecutionResult }) {
  const stdoutEndRef = useRef<HTMLDivElement>(null);
  const hasStdout = result.stdout && result.stdout.length > 0;
  const hasStderr = result.stderr && result.stderr.length > 0;

  // Auto-scroll to bottom when output changes
  useEffect(() => {
    stdoutEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [result.stdout, result.stderr]);

  return (
    <div className="flex h-full flex-col">
      {/* Metrics bar */}
      <div className="flex items-center gap-3 border-b border-surface-800 px-3 py-1.5 text-xs">
        <span className="flex items-center gap-1 text-surface-500">
          Status:
          <span className={`font-medium ${
            result.status === 'Accepted' ? 'text-green-400' : 'text-amber-400'
          }`}>
            {result.status}
          </span>
        </span>
        {result.exit_code !== null && (
          <span className="text-surface-500">
            Exit code: <span className="font-medium text-white">{result.exit_code}</span>
          </span>
        )}
        {result.time !== null && (
          <span className="text-surface-500">
            Time: <span className="font-medium text-white">{result.time}s</span>
          </span>
        )}
        {result.memory !== null && (
          <span className="text-surface-500">
            Memory: <span className="font-medium text-white">{formatMemory(result.memory)}</span>
          </span>
        )}
      </div>

      {/* Output area */}
      <div className="flex-1 overflow-y-auto p-3 font-mono text-xs leading-relaxed">
        {/* stdout */}
        {hasStdout && (
          <pre className="mb-2 whitespace-pre-wrap text-green-300">{result.stdout}</pre>
        )}

        {/* stderr — red tint */}
        {hasStderr && (
          <pre className="mb-2 whitespace-pre-wrap text-red-400">{result.stderr}</pre>
        )}

        {/* No output at all */}
        {!hasStdout && !hasStderr && (
          <p className="text-surface-500 italic">No output produced</p>
        )}

        <div ref={stdoutEndRef} />
      </div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────

export default function ExecutionPanel({ result, error, isRunning, onRetry }: ExecutionPanelProps) {
  const [collapsed, setCollapsed] = useState(true);

  // Auto-expand when running or when we have a result
  useEffect(() => {
    if (isRunning || result !== null || error !== null) {
      setCollapsed(false);
    }
  }, [isRunning, result, error]);

  // Determine which state to show
  const showEmpty = !isRunning && !error && !result;

  return (
    <div className={`border-t border-surface-800 bg-surface-950 transition-all duration-200 ${
      collapsed ? 'h-8' : 'h-48'
    }`}>
      {/* Header bar */}
      <div className="flex h-8 items-center justify-between border-b border-surface-800 px-3">
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          className="flex items-center gap-1.5 text-xs text-surface-500 hover:text-white transition-colors"
        >
          <svg
            className={`h-3 w-3 transition-transform ${collapsed ? '' : 'rotate-90'}`}
            viewBox="0 0 12 12"
            fill="none"
          >
            <path d="M4 2l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>Output {isRunning ? '(running...)' : ''}</span>
        </button>

        {result && !collapsed && (
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            className="text-xs text-surface-600 hover:text-white transition-colors"
          >
            Hide
          </button>
        )}
      </div>

      {/* Content area */}
      {!collapsed && (
        <div className="h-[calc(100%-2rem)] overflow-hidden">
          {isRunning && <LoadingState />}
          {!isRunning && error && <ErrorState message={error} onRetry={onRetry} />}
          {!isRunning && !error && showEmpty && <EmptyState />}
          {!isRunning && !error && result && <ResultDisplay result={result} />}
        </div>
      )}
    </div>
  );
}

// ─── Helpers ───────────────────────────────────────────────

function formatMemory(kb: number): string {
  if (kb >= 1024) {
    return `${(kb / 1024).toFixed(2)} MB`;
  }
  return `${kb.toFixed(0)} KB`;
}
