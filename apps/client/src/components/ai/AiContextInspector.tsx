/**
 * AiContextInspector — collapsible per-answer inspector showing tool activity.
 *
 * Collapsed: one summary row.
 * Expanded: per-tool rows, summary stats, truncation/budget warnings, server status.
 */
import { useState, useCallback, useEffect } from 'react';
import type { ToolActivity, ContextSummary } from '../../hooks/useAiContext';

interface AiContextInspectorProps {
  activity: ToolActivity[];
  context: ContextSummary | null;
  contextTokensUsed: number;
}

/** Format milliseconds to a human-friendly short string. */
function fmtMs(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

/** Format a token count to a human-friendly string (2000 → "2k", 4200 → "4.2k"). */
function fmtTokens(n: number): string {
  if (n < 1000) return `${n}`;
  const k = n / 1000;
  return `${k % 1 === 0 ? k.toFixed(0) : k.toFixed(1)}k`;
}

/** Phase badge marker. */
function phaseMarker(phase: ToolActivity['phase']): string {
  switch (phase) {
    case 'cached': return '⚡'; // lightning bolt
    case 'error': return '!';
    case 'reasoning': return '💭'; // thought bubble
    default: return '';
  }
}

/** Server health badge from context-status fetch. */
interface ServerInfo {
  name: string;
  health: string;
  tool_count: number;
  transport: string;
}

export function AiContextInspector({ activity, context, contextTokensUsed }: AiContextInspectorProps) {
  const [expanded, setExpanded] = useState(false);
  const [servers, setServers] = useState<ServerInfo[] | null>(null);
  const [serversLoading, setServersLoading] = useState(false);
  const [serversError, setServersError] = useState<string | null>(null);

  // Fetch server status once when expanded for the first time.
  const fetchServers = useCallback(async () => {
    if (servers !== null || serversLoading) return;
    setServersLoading(true);
    setServersError(null);
    try {
      const res = await fetch('/api/v1/ai/context-status');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setServers(data.servers ?? []);
    } catch (err) {
      setServersError((err as Error).message || 'Failed to load');
    } finally {
      setServersLoading(false);
    }
  }, [servers, serversLoading]);

  useEffect(() => {
    if (expanded) fetchServers();
  }, [expanded, fetchServers]);

  // Hide entirely when no tools ran.
  if (activity.length === 0 && !context) return null;

  const toolCount = activity.length;
  const cachedCount = activity.filter((a) => a.phase === 'cached').length;
  const totalMs = context?.tool_ms ?? activity.reduce((s, a) => s + (a.durationMs ?? 0), 0);
  const rounds = context?.rounds ?? 0;
  const truncated = context?.truncated ?? false;
  const budgetExhausted = context?.budget_exhausted ?? false;

  return (
    <div className="border-t border-surface-800/60">
      {/* Collapsed summary */}
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center justify-between px-3 py-2 text-left transition-colors hover:bg-surface-800/30"
      >
        <span className="text-[10px] font-medium uppercase tracking-wider text-surface-400">
          Context
          {' · '}
          {toolCount} tool{toolCount !== 1 ? 's' : ''}
          {cachedCount > 0 && ` · ${cachedCount} cached`}
          {contextTokensUsed > 0 && ` · ${fmtTokens(contextTokensUsed)} tokens`}
          {totalMs > 0 && ` · ${fmtMs(totalMs)}`}
        </span>
        <svg
          className={`h-3 w-3 text-surface-500 transition-transform ${expanded ? 'rotate-180' : ''}`}
          viewBox="0 0 16 16"
          fill="none"
        >
          <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>

      {/* Expanded detail */}
      {expanded && (
        <div className="space-y-2 px-3 pb-3">
          {/* Tool rows */}
          {activity.map((a) => (
            <div
              key={a.id}
              className="flex items-center justify-between rounded-md bg-surface-800/40 px-2.5 py-1.5"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="shrink-0 rounded bg-surface-700/60 px-1.5 py-0.5 text-[9px] font-medium text-surface-300">
                  {a.server}
                </span>
                <span className="truncate text-[10px] text-surface-300">{a.label}</span>
                {phaseMarker(a.phase) && (
                  <span className="shrink-0 text-[10px]">{phaseMarker(a.phase)}</span>
                )}
              </div>
              <span className="shrink-0 pl-2 text-[10px] text-surface-500">
                {a.durationMs != null ? fmtMs(a.durationMs) : a.phase === 'start' ? '...' : ''}
              </span>
            </div>
          ))}

          {/* Summary line */}
          {context && (
            <div className="text-[10px] text-surface-500">
              {rounds} round{rounds !== 1 ? 's' : ''}
              {' · '}{fmtMs(totalMs)} tool time
              {' · '}{fmtTokens(context.context_tokens_used)} context tokens
            </div>
          )}

          {/* Warnings */}
          {truncated && (
            <div className="rounded-md bg-warning/10 px-2.5 py-1.5 text-[10px] text-warning">
              Some tool output was shortened to fit the context window.
            </div>
          )}
          {budgetExhausted && (
            <div className="rounded-md bg-error/10 px-2.5 py-1.5 text-[10px] text-error">
              The tool budget ran out; the answer may be incomplete.
            </div>
          )}

          {/* Servers disclosure */}
          <div className="pt-1">
            <div className="text-[9px] font-semibold uppercase tracking-wider text-surface-600">
              Servers
            </div>
            {serversLoading && (
              <div className="py-1 text-[10px] text-surface-500">Loading...</div>
            )}
            {serversError && (
              <div className="py-1 text-[10px] text-error">{serversError}</div>
            )}
            {servers && servers.length === 0 && (
              <div className="py-1 text-[10px] text-surface-500">No servers registered</div>
            )}
            {servers && servers.map((s) => (
              <div
                key={s.name}
                className="flex items-center justify-between py-0.5 text-[10px]"
              >
                <span className="text-surface-300">{s.name}</span>
                <span className={
                  s.health === 'ready' ? 'text-success' :
                  s.health === 'connecting' ? 'text-warning' :
                  'text-surface-600'
                }>
                  {s.health} ({s.tool_count} tools)
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
