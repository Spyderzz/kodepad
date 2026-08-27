/**
 * AIPanel — AI code assistance sidebar.
 * Explain, fix, and generate tests via SSE streaming.
 */
import { useState, useRef, useCallback } from 'react';
import { useAuth } from '@clerk/clerk-react';
import { getSessionToken } from '../../services/api';

interface AIPanelProps {
  code: string;
  language: string;
  roomNanoid?: string;
  onInsertCode?: (code: string) => void;
}

type AIFeature = 'explain' | 'fix' | 'test' | null;

export function AIPanel({ code, language, roomNanoid, onInsertCode }: AIPanelProps) {
  const { isSignedIn } = useAuth();
  const [activeFeature, setActiveFeature] = useState<AIFeature>(null);
  const [response, setResponse] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  const streamAI = useCallback(async (feature: AIFeature, extraBody: Record<string, unknown> = {}) => {
    if (!code || !feature) return;
    setActiveFeature(feature);
    setResponse('');
    setError(null);
    setStreaming(true);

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

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const text = decoder.decode(value, { stream: true });
        for (const line of text.split('\n')) {
          if (line.startsWith('data: ')) {
            const data = line.slice(6);
            if (data === '[DONE]') break;
            try {
              const parsed = JSON.parse(data);
              if (parsed.token) {
                fullText += parsed.token;
                setResponse(fullText);
              }
            } catch { /* ignore partial chunk parse errors */ }
          }
        }
      }
    } catch (err: unknown) {
      if ((err as Error).name === 'AbortError') return;
      setError((err as Error).message || 'AI request failed');
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  }, [code, language, roomNanoid]);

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
              if (feat === 'fix') { setErrorMessage(''); streamAI('fix', { error: errorMessage || undefined }); }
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
            <div className="flex items-center gap-2.5">
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
              <span className="text-xs text-surface-500">Thinking...</span>
            </div>
          </div>
        )}

        {response && (
          <div className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-surface-200">
            {response}
            {streaming && <span className="inline-block h-3.5 w-1.5 animate-pulse bg-brand-400 ml-0.5 rounded-sm" />}
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-error/20 bg-error/5 px-3 py-2 text-xs text-error">
            {error}
          </div>
        )}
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
