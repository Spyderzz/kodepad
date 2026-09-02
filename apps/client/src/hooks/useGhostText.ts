/**
 * useGhostText — React hook for AI-powered ghost text completions.
 *
 * Monitors editor content changes, debounces at 300ms typing pause,
 * requests completions from the server, and provides APIs to accept/dismiss.
 *
 * Integration: Use with MonacoEditor to render ghost text as inline decorations.
 */
import { useEffect, useRef, useCallback, useState } from 'react';
import { apiPost } from '../services/api';

interface UseGhostTextOptions {
  onAccept?: (completion: string) => void;
  onDismiss?: () => void;
  language?: string;
  /**
   * Room the completions belong to. Without it the server has no room to
   * attribute the usage to, so nothing is logged and no acceptance is reported.
   */
  roomNanoid?: string;
}

interface UseGhostTextReturn {
  ghostText: string;
  isFetching: boolean;
  triggerCompletion: (contextBefore: string, contextAfter?: string) => void;
  acceptGhostText: () => void;
  dismissGhostText: () => void;
}

const DEBOUNCE_MS = 300;

export function useGhostText({
  onAccept,
  onDismiss,
  language = 'javascript',
  roomNanoid,
}: UseGhostTextOptions = {}): UseGhostTextReturn {
  const [ghostText, setGhostText] = useState('');
  const [isFetching, setIsFetching] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCompletionRef = useRef('');
  // Usage log row the displayed suggestion was recorded under, so accepting it
  // can be reported back. Cleared whenever the suggestion goes away.
  const logIdRef = useRef<string | null>(null);

  // Clear any pending debounce on unmount so the completion callback can never
  // fire on an unmounted component.
  useEffect(() => {
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
    };
  }, []);

  /**
   * Debounce and trigger a completion request.
   * Called on every keystroke by the editor.
   */
  const triggerCompletion = useCallback(
    (contextBefore: string, contextAfter?: string) => {
      // Clear any pending debounce
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }

      // Don't fetch if context is empty or too short
      if (!contextBefore || contextBefore.trim().length < 3) {
        setGhostText('');
        return;
      }

      // Debounce
      debounceRef.current = setTimeout(async () => {
        setIsFetching(true);

        try {
          const result = await apiPost<{
            completion: string;
            cached: boolean;
            log_id?: string | null;
          }>('/ai/complete', {
            contextBefore,
            contextAfter,
            language,
            room_nanoid: roomNanoid,
          });

          if (result.completion) {
            setGhostText(result.completion);
            lastCompletionRef.current = result.completion;
            logIdRef.current = result.log_id ?? null;
          } else {
            setGhostText('');
            logIdRef.current = null;
          }
        } catch {
          // AI service unavailable — silently fail, no ghost text
          setGhostText('');
          logIdRef.current = null;
        } finally {
          setIsFetching(false);
        }
      }, DEBOUNCE_MS);
    },
    [language, roomNanoid],
  );

  /**
   * Accept the current ghost text (e.g., on Tab press).
   */
  const acceptGhostText = useCallback(() => {
    if (ghostText) {
      onAccept?.(ghostText);
      setGhostText('');
      lastCompletionRef.current = '';

      // Report the acceptance for the academic integrity report. Fire and
      // forget: the editor already has the code, and a failed report is not
      // worth interrupting typing over.
      const logId = logIdRef.current;
      logIdRef.current = null;
      if (logId) {
        void apiPost(`/ai/${logId}/accepted`).catch(() => {
          // Nothing to do — the row keeps its recorded state.
        });
      }
    }
  }, [ghostText, onAccept]);

  /**
   * Dismiss the current ghost text (e.g., on keystroke or Escape).
   */
  const dismissGhostText = useCallback(() => {
    if (ghostText) {
      setGhostText('');
      logIdRef.current = null;
      onDismiss?.();
    }
  }, [ghostText, onDismiss]);

  return {
    ghostText,
    isFetching,
    triggerCompletion,
    acceptGhostText,
    dismissGhostText,
  };
}
