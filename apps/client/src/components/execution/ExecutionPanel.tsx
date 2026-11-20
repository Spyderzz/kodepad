/**
 * ExecutionPanel — Developer-grade collapsible bottom panel showing code execution output and stdin.
 * Styled in Tokyo Night aesthetic with terminal tabs, copy/clear actions, execution metrics, and stdin input.
 */
import { useState, useEffect, useRef } from 'react';
import type { ExecutionResult } from '@kodepad/shared';

interface ExecutionPanelProps {
  result: ExecutionResult | null;
  error: string | null;
  isRunning: boolean;
  onRetry?: () => void;
  stdin?: string;
  onStdinChange?: (stdin: string) => void;
  onClear?: () => void;
}

type Tab = 'output' | 'stdin';

function EmptyState() {
  return (
    <div className="flex h-full flex-col items-center justify-center text-center select-none py-6">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface-900 border border-surface-800 text-surface-500 mb-2.5">
        <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <polyline points="4 17 10 11 4 5" />
          <line x1="12" y1="19" x2="20" y2="19" />
        </svg>
      </div>
      <p className="text-xs font-medium text-surface-400">Ready to execute</p>
      <p className="text-[11px] text-surface-600 mt-0.5">
        Press <kbd className="px-1.5 py-0.5 rounded bg-surface-800 text-surface-300 font-mono text-[10px] border border-surface-700">Ctrl+Enter</kbd> or click <span className="text-brand-400 font-medium">Run</span> to test your code
      </p>
    </div>
  );
}

function LoadingState() {
  return (
    <div className="h-full flex flex-col justify-center px-4 py-3 space-y-2.5">
      <div className="flex items-center gap-2 text-xs text-brand-400 font-mono mb-1">
        <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 16 16" fill="none">
          <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="2" opacity="0.25" />
          <path d="M14 8a6 6 0 00-6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
        <span>Compiling & executing code in sandbox...</span>
      </div>
      <div className="skeleton h-3 w-4/5 rounded bg-surface-800/60" />
      <div className="skeleton h-3 w-3/5 rounded bg-surface-800/60" />
      <div className="skeleton h-3 w-2/3 rounded bg-surface-800/60" />
    </div>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  // Offer friendly guidance if common error
  const isNoCode = message.toLowerCase().includes('missing required fields') || message.toLowerCase().includes('empty code');
  const isUnavailable = message.toLowerCase().includes('unavailable') || message.toLowerCase().includes('connect');

  return (
    <div className="flex h-full flex-col items-center justify-center px-4 py-4 text-center">
      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-error/10 border border-error/20 text-error mb-2">
        <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
          <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
        </svg>
      </div>

      <p className="text-xs font-semibold text-error max-w-lg leading-relaxed">
        {isNoCode
          ? 'No code found to run'
          : isUnavailable
          ? 'Execution sandbox is temporarily unreachable'
          : message}
      </p>

      <p className="text-[11px] text-surface-500 mt-1 max-w-md">
        {isNoCode
          ? 'Write or paste your code in the editor above before running.'
          : isUnavailable
          ? 'The code execution engine is starting up or offline. Please retry in a few moments.'
          : message}
      </p>

      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-surface-800 px-3 py-1.5 text-xs font-medium text-surface-200 hover:bg-surface-700 hover:text-white transition-colors border border-surface-700 active:scale-95"
        >
          <svg className="h-3 w-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M2.5 8a5.5 5.5 0 0110.15-2.85M13.5 8a5.5 5.5 0 01-10.15 2.85" strokeLinecap="round" />
            <path d="M13.5 3v3h-3M2.5 13v-3h3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>Retry Execution</span>
        </button>
      )}
    </div>
  );
}

function ResultDisplay({ result }: { result: ExecutionResult }) {
  const stdoutEndRef = useRef<HTMLDivElement>(null);
  const hasStdout = Boolean(result.stdout && result.stdout.length > 0);
  const hasStderr = Boolean(result.stderr && result.stderr.length > 0);

  useEffect(() => {
    stdoutEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [result.stdout, result.stderr]);

  return (
    <div className="flex h-full flex-col bg-[#090d16] font-mono text-xs leading-relaxed overflow-hidden">
      <div className="flex-1 overflow-y-auto p-3.5 select-text">
        {hasStdout && (
          <pre className="whitespace-pre-wrap text-emerald-400 font-mono">{result.stdout}</pre>
        )}
        {hasStderr && (
          <pre className="mt-2 whitespace-pre-wrap text-rose-400 font-mono border-t border-rose-950/60 pt-2">{result.stderr}</pre>
        )}
        {!hasStdout && !hasStderr && (
          <p className="text-surface-600 italic select-none">Program exited with code {result.exit_code ?? 0} (no output produced)</p>
        )}
        <div ref={stdoutEndRef} />
      </div>
    </div>
  );
}

function formatMemory(kb: number): string {
  if (kb >= 1024) return `${(kb / 1024).toFixed(1)} MB`;
  return `${kb.toFixed(0)} KB`;
}

export function ExecutionPanel({
  result,
  error,
  isRunning,
  onRetry,
  stdin = '',
  onStdinChange,
  onClear,
}: ExecutionPanelProps) {
  const [collapsed, setCollapsed] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>('output');
  const [copied, setCopied] = useState(false);

  // Auto-expand panel when a run starts or completes
  useEffect(() => {
    if (isRunning || result !== null || error !== null) {
      setCollapsed(false);
    }
  }, [isRunning, result, error]);

  const showEmpty = !isRunning && !error && !result;

  const handleCopy = () => {
    if (!result) return;
    const text = [result.stdout, result.stderr].filter(Boolean).join('\n');
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const panelHeightClass = collapsed ? 'h-9' : expanded ? 'h-80' : 'h-56';

  return (
    <div className={`border-t border-surface-800/80 bg-surface-950 transition-all duration-200 flex flex-col ${panelHeightClass}`}>
      {/* ─── Header Bar ────────────────────────────────────────── */}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-surface-800/70 bg-surface-950 px-2.5 select-none">
        {/* Left: Tab Switcher & Collapse Toggle */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className="flex h-6 w-6 items-center justify-center rounded text-surface-500 hover:text-white hover:bg-surface-900 transition-colors"
            title={collapsed ? 'Expand Output' : 'Collapse Output'}
          >
            <svg
              className={`h-3.5 w-3.5 transition-transform duration-150 ${collapsed ? '' : 'rotate-90'}`}
              viewBox="0 0 12 12"
              fill="none"
            >
              <path d="M4 2l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>

          {/* Terminal / Output Tab */}
          <button
            type="button"
            onClick={() => { setActiveTab('output'); setCollapsed(false); }}
            className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
              activeTab === 'output' && !collapsed
                ? 'bg-surface-900 text-white shadow-xs'
                : 'text-surface-400 hover:text-surface-200'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isRunning
                  ? 'bg-amber-400 animate-pulse'
                  : error
                  ? 'bg-error'
                  : result
                  ? result.status === 'Accepted' ? 'bg-success' : 'bg-warning'
                  : 'bg-surface-600'
              }`}
            />
            <span>Terminal</span>
            {isRunning && <span className="text-[10px] text-amber-400 font-mono">(running...)</span>}
          </button>

          {/* STDIN Input Tab */}
          {onStdinChange && (
            <button
              type="button"
              onClick={() => { setActiveTab('stdin'); setCollapsed(false); }}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                activeTab === 'stdin' && !collapsed
                  ? 'bg-surface-900 text-white shadow-xs'
                  : 'text-surface-400 hover:text-surface-200'
              }`}
            >
              <span>Input (stdin)</span>
              {stdin.trim().length > 0 && (
                <span className="h-1.5 w-1.5 rounded-full bg-brand-400" />
              )}
            </button>
          )}
        </div>

        {/* Right: Metrics & Actions */}
        <div className="flex items-center gap-2">
          {/* Metrics Pills (only when result available) */}
          {result && !collapsed && activeTab === 'output' && (
            <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-mono text-surface-400 mr-1">
              <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                result.status === 'Accepted' ? 'bg-success/15 text-success' : 'bg-warning/15 text-warning'
              }`}>
                {result.status}
              </span>
              {result.time !== null && (
                <span className="bg-surface-900 px-1.5 py-0.5 rounded border border-surface-800 text-[10px] text-surface-300">
                  ⚡ {result.time}s
                </span>
              )}
              {result.memory !== null && (
                <span className="bg-surface-900 px-1.5 py-0.5 rounded border border-surface-800 text-[10px] text-surface-300">
                  💾 {formatMemory(result.memory)}
                </span>
              )}
              {result.exit_code !== null && (
                <span className="bg-surface-900 px-1.5 py-0.5 rounded border border-surface-800 text-[10px] text-surface-400">
                  exit: {result.exit_code}
                </span>
              )}
            </div>
          )}

          {/* Copy Button */}
          {result && !collapsed && activeTab === 'output' && (
            <button
              type="button"
              onClick={handleCopy}
              className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-surface-400 hover:text-white rounded hover:bg-surface-900 transition-colors"
              title="Copy output to clipboard"
            >
              <svg className="h-3 w-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
                <rect x="5" y="5" width="8" height="8" rx="1.5" />
                <path d="M3 11V3.5A1.5 1.5 0 014.5 2H11" />
              </svg>
              <span>{copied ? 'Copied!' : 'Copy'}</span>
            </button>
          )}

          {/* Clear Button */}
          {(result || error) && !collapsed && onClear && (
            <button
              type="button"
              onClick={onClear}
              className="px-2 py-1 text-[11px] font-medium text-surface-500 hover:text-surface-300 rounded hover:bg-surface-900 transition-colors"
              title="Clear terminal output"
            >
              Clear
            </button>
          )}

          {/* Expand/Compact Height Toggle */}
          {!collapsed && (
            <button
              type="button"
              onClick={() => setExpanded(!expanded)}
              className="p-1 text-surface-500 hover:text-white rounded hover:bg-surface-900 transition-colors"
              title={expanded ? 'Compact height' : 'Expand height'}
            >
              <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
                {expanded ? (
                  <path d="M11 6L8 9 5 6" strokeLinecap="round" strokeLinejoin="round" />
                ) : (
                  <path d="M5 10L8 7 11 10" strokeLinecap="round" strokeLinejoin="round" />
                )}
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* ─── Content Area ───────────────────────────────────────── */}
      {!collapsed && (
        <div className="flex-1 overflow-hidden bg-[#0a0e18]">
          {activeTab === 'stdin' && onStdinChange ? (
            <div className="flex h-full flex-col p-3">
              <label htmlFor="terminal-stdin" className="text-[11px] font-medium text-surface-400 mb-1.5 flex items-center justify-between">
                <span>Standard Input (passed to program during execution):</span>
                <span className="text-surface-600 font-mono text-[10px]">{stdin.length} chars</span>
              </label>
              <textarea
                id="terminal-stdin"
                value={stdin}
                onChange={(e) => onStdinChange(e.target.value)}
                placeholder="Type stdin inputs here (e.g. arguments, numbers, strings for interactive input)..."
                className="flex-1 w-full resize-none rounded-lg border border-surface-800 bg-surface-950 p-2.5 font-mono text-xs text-surface-200 placeholder-surface-600 focus:border-brand-500 focus:outline-none"
              />
            </div>
          ) : (
            <>
              {isRunning && <LoadingState />}
              {!isRunning && error && <ErrorState message={error} onRetry={onRetry} />}
              {!isRunning && !error && showEmpty && <EmptyState />}
              {!isRunning && !error && result && <ResultDisplay result={result} />}
            </>
          )}
        </div>
      )}
    </div>
  );
}
