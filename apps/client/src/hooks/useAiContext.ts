/**
 * useAiContext — ephemeral state for the MCP context inspector.
 *
 * Fed by SSE frames pushed from AIPanel's stream reader.  No fetching, no
 * subscriptions — the component that owns the stream pushes frames in, which
 * keeps the hook testable without a network fake.
 */
import { useState, useCallback, useRef } from 'react';

export interface ToolActivity {
  /** `${server}__${name}#${seq}` — a tool can run twice in different rounds. */
  id: string;
  server: string;
  name: string;
  label: string;
  phase: 'start' | 'done' | 'error' | 'cached' | 'reasoning';
  durationMs?: number;
}

export interface ContextSummary {
  tools_used: Array<{
    server: string;
    tool: string;
    summary: string;
    duration_ms: number;
    cached: boolean;
    ok: boolean;
    result_bytes: number;
  }>;
  rounds: number;
  tool_ms: number;
  truncated: boolean;
  budget_exhausted: boolean;
  context_tokens_used: number;
}

/** Build a stable activity id from the tool frame's identifying fields. */
function activityId(frame: {
  server: string;
  name: string;
  seq: number;
}): string {
  return `${frame.server}__${frame.name}#${frame.seq}`;
}

export function useAiContext() {
  const [activity, setActivity] = useState<ToolActivity[]>([]);
  const [context, setContext] = useState<ContextSummary | null>(null);
  const [contextTokensUsed, setContextTokensUsed] = useState(0);

  // Track running tool — the last `start` without a terminal phase.
  const runningRef = useRef<ToolActivity | null>(null);

  const onToolFrame = useCallback(
    (frame: NonNullable<import('@kodepad/shared').AiToolFrame['tool']>) => {
      const id = activityId(frame);
      const patch: ToolActivity = {
        id,
        server: frame.server,
        name: frame.name,
        label: frame.label,
        phase: frame.phase,
        durationMs: frame.duration_ms,
      };

      setActivity((prev) => {
        const idx = prev.findIndex((a) => a.id === id);
        if (idx === -1) return [...prev, patch];
        const next = [...prev];
        next[idx] = patch;
        return next;
      });

      // Update running tracker.
      if (frame.phase === 'start') {
        runningRef.current = patch;
      } else {
        // Terminal phase — if this was the running tool, clear it.
        if (runningRef.current?.id === id) {
          runningRef.current = null;
        }
      }
    },
    [],
  );

  const onContextFrame = useCallback(
    (frame: NonNullable<import('@kodepad/shared').AiContextFrame['context']>) => {
      setContext({
        tools_used: frame.tools_used,
        rounds: frame.rounds,
        tool_ms: frame.tool_ms,
        truncated: frame.truncated,
        budget_exhausted: frame.budget_exhausted,
        context_tokens_used: frame.context_tokens_used,
      });
      setContextTokensUsed(frame.context_tokens_used);
    },
    [],
  );

  const reset = useCallback(() => {
    setActivity([]);
    setContext(null);
    setContextTokensUsed(0);
    runningRef.current = null;
  }, []);

  return {
    activity,
    context,
    running: runningRef.current,
    contextTokensUsed,
    onToolFrame,
    onContextFrame,
    reset,
  } as const;
}
