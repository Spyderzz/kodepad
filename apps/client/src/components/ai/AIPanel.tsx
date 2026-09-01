/**
 * AIPanel — AI code assistance sidebar.
 * Explain, fix, and generate tests via SSE streaming.
 */
import { useState, useRef, useCallback } from 'react';
import { useAuth } from '@clerk/clerk-react';
import { getSessionToken } from '../../services/api';
import { useAiContext } from '../../hooks/useAiContext';
import { AiContextInspector } from './AiContextInspector';

interface AIPanelProps {
  /**
   * Read the editor's current text. A getter rather than a string: the panel needs
   * the code only when a button is pressed, and a prop would have the whole
   * document re-cloned and re-passed on every keystroke.
   */
  getCode: () => string;
  language: string;
  roomNanoid?: string;
  onInsertCode?: (code: string) => void;
}

type AIFeature = 'explain' | 'fix' | 'test' | null;

export function AIPanel({ getCode, language, roomNanoid, onInsertCode }: AIPanelProps) {
  const { isSignedIn } = useAuth();
  const [activeFeature, setActiveFeature] = useState<AIFeature>(null);
  const [response, setResponse] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const ctx = useAiContext();
  const { onToolFrame, onContextFrame, reset: ctxReset } = ctx;

  const streamAI = useCallback(async (feature: AIFeature, extraBody: Record<string, unknown> = {}) => {
    const code = getCode();
    if (!code || !feature) return;
    setActiveFeature(feature);
    setResponse('');
    setError(null);
    setStreaming(true);
    ctxReset();

    try {
      const token = await getSessionToken();
      const endpoint = feature === 'explain' ? '/api/v1/ai/explain'
        : feature === 'fix' ? '/api/v1/ai/fix'
        : '/api/v1/ai/test';

      abortRef.current = new AbortController();
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ code, language, room_nanoid: roomNanoid, ...extraBody }),
        signal: abortRef.current.signal,
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error?.message || 'AI request failed');
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error('No response stream');

      const decoder = new TextDecoder();
      let fullText = '';
      // Chunk boundaries are TCP's, not the stream's: a `data: {"token": "..."}`
      // frame is routinely split across two reads. Whatever follows the last
      // newline in a chunk is an incomplete line, and has to wait for the next
      // one — parse it now and JSON.parse is handed half a payload, silently
      // dropping the words it carried.
      let pending = '';
      let ended = false;

      /** Handle one complete SSE line. Returns false once the stream is over. */
      const consume = (line: string): boolean => {
        if (!line.startsWith('data: ')) return true;
        const data = line.slice(6).trim();
        if (!data) return true;
        if (data === '[DONE]') return false;

        try {
          const parsed = JSON.parse(data) as {
            token?: string;
            error?: string;
            done?: boolean;
            tool?: import('@kodepad/shared').AiToolFrame['tool'];
            context?: import('@kodepad/shared').AiContextFrame['context'];
          };
          // MCP tool/context frames — processed but not appended to text.
          if (parsed.tool) { onToolFrame(parsed.tool); return true; }
          if (parsed.context) { onContextFrame(parsed.context); return true; }
          if (parsed.token) {
            fullText += parsed.token;
            setResponse(fullText);
          }
          // A mid-stream failure arrives as a frame, not a status code, so without
          // this the panel would present a truncated answer as a complete one.
          if (parsed.error) setError(parsed.error);
          if (parsed.done) return false;
        } catch {
          // A whole line that still is not JSON — nothing recoverable in it.
        }
        return true;
      };

      while (!ended) {
        const { done, value } = await reader.read();
        pending += decoder.decode(value, { stream: !done });

        const lines = pending.split('\n');
        // Hold the trailing fragment back for the next read. On the last read
        // there is no next read, so what remains is all there is going to be.
        pending = done ? '' : (lines.pop() ?? '');

        for (const line of lines) {
          if (!consume(line)) {
            ended = true;
            break;
          }
        }

        if (done) break;
      }
    } catch (err: unknown) {
      if ((err as Error).name === 'AbortError') return;
      setError((err as Error).message || 'AI request failed');
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  }, [getCode, language, roomNanoid, onToolFrame, onContextFrame, ctxReset]);

  function handleInsert() {
    if (response && onInsertCode) onInsertCode(response);
    // No acceptance tracking for now — server logs usage on stream completion.
  }

  function handleCancel() {
    abortRef.current?.abort();
    setStreaming(false);
    setActiveFeature(null);
  }

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex h-9 items-center border-b border-surface-800/60 px-3">
        <span className="text-xs font-semibold text-surface-400">AI Assistant</span>
      </div>

      {/* Feature buttons */}
      <div className="flex gap-1.5 border-b border-surface-800/60 p-2.5">
        {(['explain', 'fix', 'test'] as const).map((feat) => (
          <button
            key={feat}
            onClick={() => {
              if (feat === 'fix') { setErrorMessage(''); streamAI('fix', { errorMessage: errorMessage || undefined }); }
              else streamAI(feat);
            }}
            disabled={!isSignedIn || streaming}
            className={`flex-1 rounded-lg px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wider transition-all ${
              activeFeature === feat
                ? 'bg-brand-600 text-white shadow-sm'
                : 'bg-surface-800/60 text-surface-400 hover:bg-surface-700/60 hover:text-white'
            } disabled:opacity-40`}
          >
            {feat}
          </button>
        ))}
      </div>

      {/* Error input for fix */}
      {activeFeature === 'fix' && (
        <div className="border-b border-surface-800/60 p-2.5">
          <input
            value={errorMessage}
            onChange={(e) => setErrorMessage(e.target.value)}
            placeholder="Describe the error (optional)..."
            className="w-full rounded-lg bg-surface-800/60 px-2.5 py-1.5 text-xs text-white placeholder-surface-500 outline-none ring-1 ring-surface-700/60 focus:ring-brand-500/30"
          />
        </div>
      )}

      {/* Response area */}
      <div className="flex-1 overflow-y-auto p-3">
        {!activeFeature && !streaming && (
          <div className="flex h-full items-center justify-center">
            <p className="text-center text-xs text-surface-600">
              Select an option above to analyze your code.
            </p>
          </div>
        )}

        {streaming && !response && (
          <div className="flex items-center justify-center py-10">
            {ctx.running ? (
              <div className="flex items-center gap-2">
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
                <span className="rounded-full bg-brand-500/10 px-2 py-0.5 text-[10px] font-medium text-brand-300">
                  {ctx.running.label}...
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2.5">
                <div className="h-5 w-5 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
                <span className="text-xs text-surface-500">Thinking...</span>
              </div>
            )}
          </div>
        )}

        {response && (
          <div className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-surface-200">
            {response}
            {streaming && ctx.running && (
              <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-brand-500/10 px-1.5 py-0.5 align-middle text-[9px] font-medium text-brand-300">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand-400" />
                {ctx.running.label}
              </span>
            )}
            {streaming && !ctx.running && <span className="inline-block h-3.5 w-1.5 animate-pulse bg-brand-400 ml-0.5 rounded-sm" />}
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-error/20 bg-error/5 px-3 py-2 text-xs text-error">
            {error}
          </div>
        )}

        <AiContextInspector
          activity={ctx.activity}
          context={ctx.context}
          contextTokensUsed={ctx.contextTokensUsed}
        />
      </div>

      {/* Actions */}
      {response && !streaming && (
        <div className="flex gap-2 border-t border-surface-800/60 p-2.5">
          {onInsertCode && (
            <button
              onClick={handleInsert}
              className="flex-1 rounded-lg bg-brand-600 py-2 text-[10px] font-semibold uppercase tracking-wider text-white hover:bg-brand-500 transition-all active:scale-[0.97]"
            >
              Insert into Editor
            </button>
          )}
          <button
            onClick={() => { setResponse(''); setActiveFeature(null); }}
            className="rounded-lg bg-surface-800/60 px-3 py-2 text-[10px] text-surface-400 hover:text-white transition-colors"
          >
            Clear
          </button>
        </div>
      )}

      {streaming && (
        <div className="border-t border-surface-800/60 p-2.5">
          <button
            onClick={handleCancel}
            className="w-full rounded-lg bg-surface-800/60 py-2 text-[10px] text-surface-400 hover:bg-surface-700/60 hover:text-white transition-colors"
          >
            Cancel
          </button>
        </div>
      )}

      {!isSignedIn && (
        <div className="border-t border-surface-800/60 p-3 text-center">
          <p className="text-[10px] text-surface-600">Sign in to use AI features</p>
        </div>
      )}
    </div>
  );
}
