/**
 * AiContextInspector component tests.
 *
 * Verifies rendering states: empty, collapsed summary, expanded detail,
 * cached markers, truncation/budget warnings, and server status fetch.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { AiContextInspector } from '../components/ai/AiContextInspector';
import type { ToolActivity, ContextSummary } from '../hooks/useAiContext';

const emptyActivity: ToolActivity[] = [];
const emptyContext: ContextSummary | null = null;

function makeActivity(overrides: Partial<ToolActivity> & { id: string; name: string }): ToolActivity {
  return {
    server: 'room',
    label: overrides.name,
    phase: 'start',
    ...overrides,
  };
}

function makeContext(overrides: Partial<ContextSummary> = {}): ContextSummary {
  return {
    tools_used: [],
    rounds: 1,
    tool_ms: 200,
    truncated: false,
    budget_exhausted: false,
    context_tokens_used: 800,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('AiContextInspector', () => {
  it('renders nothing when activity is empty and context is null', () => {
    const { container } = render(
      <AiContextInspector activity={emptyActivity} context={emptyContext} contextTokensUsed={0} />,
    );
    expect(container.innerHTML).toBe('');
  });

  it('renders collapsed summary with tool count', () => {
    render(
      <AiContextInspector
        activity={[
          makeActivity({ id: 'room__read#1', name: 'read_file' }),
          makeActivity({ id: 'room__docs#1', name: 'search_docs', phase: 'cached' }),
        ]}
        context={makeContext({ tool_ms: 350 })}
        contextTokensUsed={0}
      />,
    );
    expect(screen.getByText(/2 tools/)).toBeInTheDocument();
    expect(screen.getByText(/1 cached/)).toBeInTheDocument();
    expect(screen.getByText(/350ms/)).toBeInTheDocument();
  });

  it('expands to show tool rows when summary is clicked', () => {
    render(
      <AiContextInspector
        activity={[
          makeActivity({ id: 'room__read#1', name: 'read_file', phase: 'done', durationMs: 120 }),
          makeActivity({ id: 'room__docs#1', name: 'search_docs', phase: 'cached' }),
        ]}
        context={makeContext()}
        contextTokensUsed={0}
      />,
    );

    // Click the summary to expand
    fireEvent.click(screen.getByText(/2 tools/));

    expect(screen.getByText('read_file')).toBeInTheDocument();
    expect(screen.getByText('search_docs')).toBeInTheDocument();
    expect(screen.getByText('120ms')).toBeInTheDocument();
  });

  it('shows the cached marker for a cached phase', () => {
    render(
      <AiContextInspector
        activity={[makeActivity({ id: 'room__docs#1', name: 'search_docs', phase: 'cached' })]}
        context={makeContext()}
        contextTokensUsed={0}
      />,
    );

    fireEvent.click(screen.getByText(/1 tool/));
    expect(screen.getByText('⚡')).toBeInTheDocument(); // lightning bolt
  });

  it('shows the error marker for an error phase', () => {
    render(
      <AiContextInspector
        activity={[makeActivity({ id: 'room__gh#1', name: 'github', phase: 'error' })]}
        context={makeContext()}
        contextTokensUsed={0}
      />,
    );

    fireEvent.click(screen.getByText(/1 tool/));
    expect(screen.getByText('!')).toBeInTheDocument();
  });

  it('shows truncation warning only when truncated is true', () => {
    const { rerender } = render(
      <AiContextInspector
        activity={[makeActivity({ id: 'room__read#1', name: 'read_file' })]}
        context={makeContext({ truncated: false })}
        contextTokensUsed={0}
      />,
    );

    fireEvent.click(screen.getByText(/1 tool/));
    expect(screen.queryByText(/shortened/)).toBeNull();

    rerender(
      <AiContextInspector
        activity={[makeActivity({ id: 'room__read#1', name: 'read_file' })]}
        context={makeContext({ truncated: true })}
        contextTokensUsed={0}
      />,
    );
    expect(screen.getByText(/shortened/)).toBeInTheDocument();
  });

  it('shows budget warning only when budget_exhausted is true', () => {
    const { rerender } = render(
      <AiContextInspector
        activity={[makeActivity({ id: 'room__read#1', name: 'read_file' })]}
        context={makeContext({ budget_exhausted: false })}
        contextTokensUsed={0}
      />,
    );

    fireEvent.click(screen.getByText(/1 tool/));
    expect(screen.queryByText(/budget ran out/)).toBeNull();

    rerender(
      <AiContextInspector
        activity={[makeActivity({ id: 'room__read#1', name: 'read_file' })]}
        context={makeContext({ budget_exhausted: true })}
        contextTokensUsed={0}
      />,
    );
    expect(screen.getByText(/budget ran out/)).toBeInTheDocument();
  });

  it('fetches server status when expanded', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        enabled: true,
        servers: [{ name: 'room-tools', health: 'ready', tool_count: 3, transport: 'in-process' }],
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AiContextInspector
        activity={[makeActivity({ id: 'room__read#1', name: 'read_file' })]}
        context={makeContext()}
        contextTokensUsed={0}
      />,
    );

    fireEvent.click(screen.getByText(/1 tool/));

    await waitFor(() => {
      expect(screen.getByText('room-tools')).toBeInTheDocument();
      expect(screen.getByText(/ready/)).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenCalledWith('/api/v1/ai/context-status');
  });

  it('shows summary stats when context is provided', () => {
    render(
      <AiContextInspector
        activity={[makeActivity({ id: 'room__read#1', name: 'read_file' })]}
        context={makeContext({ rounds: 2, tool_ms: 450, context_tokens_used: 2000 })}
        contextTokensUsed={2000}
      />,
    );

    fireEvent.click(screen.getByText(/1 tool/));
    expect(screen.getByText(/2 rounds/)).toBeInTheDocument();
    expect(screen.getByText(/450ms tool time/)).toBeInTheDocument();
    expect(screen.getByText(/2k context tokens/)).toBeInTheDocument();
  });
});
