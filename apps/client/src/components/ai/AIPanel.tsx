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
  onInsertCode?: (code: string) => void;
}

type AIFeature = 'explain' | 'fix' | 'test' | null;

export function AIPanel({ code, language, onInsertCode }: AIPanelProps) {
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
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ code, language, ...extraBody }),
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

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const text = decoder.decode(value, { stream: true });
        // Parse SSE format: data: {"token": "..."}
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
            } catch { /* ignore parse errors for partial chunks */ }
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
  }, [code, language]);

  function handleInsert() {
    if (response && onInsertCode) {
      onInsertCode(response);
    }
  }

  function handleCancel() {
    abortRef.current?.abort();
    setStreaming(false);
    setActiveFeature(null);
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-9 items-center border-b border-surface-800 px-3">
        <span className="text-xs font-medium text-surface-400">AI Assistant</span>
      </div>

      {/* Feature buttons */}
      <div className="flex gap-1 border-b border-surface-800 p-2">
        <button
          onClick={() => streamAI('explain')}
          disabled={!isSignedIn || streaming}
          className={`flex-1 rounded px-2 py-1 text-[10px] font-medium transition-colors ${
            activeFeature === 'explain' ? 'bg-brand-600 text-white' : 'bg-surface-800 text-surface-400 hover:bg-surface-700 hover:text-white'
          } disabled:opacity-40`}
        >
          Explain
        </button>
        <button
          onClick={() => { setErrorMessage(''); streamAI('fix', { error: errorMessage || undefined }); }}
          disabled={!isSignedIn || streaming}
          className={`flex-1 rounded px-2 py-1 text-[10px] font-medium transition-colors ${
            activeFeature === 'fix' ? 'bg-brand-600 text-white' : 'bg-surface-800 text-surface-400 hover:bg-surface-700 hover:text-white'
          } disabled:opacity-40`}
        >
          Fix
        </button>
        <button
          onClick={() => streamAI('test')}
          disabled={!isSignedIn || streaming}
          className={`flex-1 rounded px-2 py-1 text-[10px] font-medium transition-colors ${
            activeFeature === 'test' ? 'bg-brand-600 text-white' : 'bg-surface-800 text-surface-400 hover:bg-surface-700 hover:text-white'
          } disabled:opacity-40`}
        >
          Tests
        </button>
      </div>

      {/* Error message input (for fix) */}
      {activeFeature === 'fix' && (
        <div className="border-b border-surface-800 p-2">
          <input
            value={errorMessage}
            onChange={(e) => setErrorMessage(e.target.value)}
            placeholder="Describe the error (optional)..."
            className="w-full rounded bg-surface-800 px-2 py-1 text-xs text-white placeholder-surface-500 outline-none"
          />
        </div>
      )}

      {/* Response area */}
      <div className="flex-1 overflow-y-auto p-3">
        {!activeFeature && !streaming && (
          <p className="text-center text-xs text-surface-600">
            Select an option above to analyze your code.
          </p>
        )}

        {streaming && !response && (
          <div className="flex items-center justify-center py-8">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
          </div>
        )}

        {response && (
          <div className="whitespace-pre-wrap font-mono text-xs text-surface-200 leading-relaxed">
            {response}
            {streaming && <span className="inline-block h-3 w-1.5 animate-pulse bg-brand-400 ml-0.5" />}
          </div>
        )}

        {error && (
          <div className="rounded bg-red-900/20 p-2 text-xs text-red-400">{error}</div>
        )}
      </div>

      {/* Actions */}
      {response && !streaming && (
        <div className="flex gap-2 border-t border-surface-800 p-2">
          {onInsertCode && (
            <button onClick={handleInsert} className="flex-1 rounded bg-brand-600 py-1.5 text-[10px] font-medium text-white hover:bg-brand-500 transition-colors">
              Insert into Editor
            </button>
          )}
          <button onClick={() => { setResponse(''); setActiveFeature(null); }} className="rounded bg-surface-800 px-3 py-1.5 text-[10px] text-surface-400 hover:text-white transition-colors">
            Clear
          </button>
        </div>
      )}

      {streaming && (
        <div className="border-t border-surface-800 p-2">
          <button onClick={handleCancel} className="w-full rounded bg-surface-800 py-1.5 text-[10px] text-surface-400 hover:text-white transition-colors">
            Cancel
          </button>
        </div>
      )}

      {!isSignedIn && (
        <div className="border-t border-surface-800 p-3 text-center">
          <p className="text-[10px] text-surface-500">Sign in to use AI features</p>
        </div>
      )}
    </div>
  );
}
