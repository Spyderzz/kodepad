/**
 * AIPanel SSE stream tests.
 *
 * The reader used to parse whatever bytes one `read()` happened to return, so a
 * `data: {...}` frame straddling a TCP packet boundary was handed to `JSON.parse`
 * in halves and swallowed by an empty `catch`. These tests split the wire at
 * hostile offsets and pin that every token still reaches the panel.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

vi.mock('@clerk/clerk-react', () => ({
  useAuth: () => ({ isSignedIn: true }),
}));

vi.mock('../services/api', () => ({
  getSessionToken: vi.fn(async () => 'test-token'),
}));

import { AIPanel } from '../components/ai/AIPanel';

/** Build an SSE body from frames, exactly as the server writes them. */
function wire(...frames: Array<Record<string, unknown>>): string {
  return frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join('');
}

/**
 * Serve `body` as a byte stream chopped every `stride` bytes — the packet
 * boundaries a real connection is free to pick, including mid-JSON and
 * mid-UTF-8-sequence.
 */
function streamOf(body: string, stride: number): { ok: true; body: { getReader: () => unknown } } {
  const bytes = new TextEncoder().encode(body);
  let offset = 0;

  return {
    ok: true,
    body: {
      getReader: () => ({
        read: async () => {
          if (offset >= bytes.length) return { done: true, value: undefined };
          const chunk = bytes.slice(offset, offset + stride);
          offset += stride;
          return { done: false, value: chunk };
        },
        cancel: async () => {},
      }),
    },
  };
}

function serve(body: string, stride: number) {
  const fetchMock = vi.fn(async () => streamOf(body, stride));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** Click a feature button and wait for the stream to be consumed. */
function run(feature: 'explain' | 'fix' | 'test' = 'explain') {
  render(<AIPanel getCode={() => 'const a = 1;'} language="typescript" />);
  fireEvent.click(screen.getByRole('button', { name: feature }));
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('AIPanel SSE parsing', () => {
  it('loses no token when every frame is split across chunks', async () => {
    // One byte per read: every frame, and the emoji's four bytes, straddle a
    // boundary. Nothing here can be parsed without carrying the remainder over.
    serve(
      wire(
        { token: 'Hello ', done: false },
        { token: 'world 🌍', done: false },
        { done: true },
      ),
      1,
    );

    run();

    await waitFor(() => expect(screen.getByText('Hello world 🌍')).toBeInTheDocument());
  });

  it('reassembles a payload split at an arbitrary offset', async () => {
    serve(wire({ token: 'alpha', done: false }, { token: 'beta', done: false }, { done: true }), 13);

    run();

    await waitFor(() => expect(screen.getByText('alphabeta')).toBeInTheDocument());
  });

  it('keeps a final frame that arrives without its trailing newline', async () => {
    // A body cut short of `\n\n` — the last line is complete only because the
    // stream ended, so it has to be flushed rather than held as a fragment.
    serve('data: {"token":"tail","done":false}', 4);

    run();

    await waitFor(() => expect(screen.getByText('tail')).toBeInTheDocument());
  });

  it('surfaces a failure the server reports mid-stream', async () => {
    serve(wire({ token: 'partial', done: false }, { error: 'AI service unavailable', done: true }), 9);

    run();

    await waitFor(() => expect(screen.getByText('AI service unavailable')).toBeInTheDocument());
  });

  it('stops reading at the terminal frame', async () => {
    // Anything after `done: true` belongs to no answer and must not be appended.
    serve(wire({ token: 'kept', done: false }, { done: true }, { token: 'ignored', done: false }), 5);

    run();

    await waitFor(() => expect(screen.getByText('kept')).toBeInTheDocument());
    expect(screen.queryByText(/ignored/)).toBeNull();
  });

  it('ignores comment and blank lines', async () => {
    serve(`: keep-alive\n\n${wire({ token: 'ok', done: false }, { done: true })}`, 3);

    run();

    await waitFor(() => expect(screen.getByText('ok')).toBeInTheDocument());
  });
});
