/**
 * useGhostText — React hook for AI-powered ghost text completions.
 *
 * Monitors editor content changes, debounces at 300ms typing pause,
 * requests completions from the server, and provides APIs to accept/dismiss.
 *
 * Integration: Use with MonacoEditor to render ghost text as inline decorations.
 */
import { useRef, useCallback, useState } from 'react';
import { apiPost } from '../services/api';

interface UseGhostTextOptions {
  onAccept?: (completion: string) => void;
  onDismiss?: () => void;
  language?: string;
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
}: UseGhostTextOptions = {}): UseGhostTextReturn {
  const [ghostText, setGhostText] = useState('');
  const [isFetching, setIsFetching] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCompletionRef = useRef('');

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
          const result = await apiPost<{ completion: string; cached: boolean }>(
            '/ai/complete',
            {
              contextBefore,
              contextAfter,
              language,
            },
          );

          if (result.completion) {
            setGhostText(result.completion);
            lastCompletionRef.current = result.completion;
          } else {
            setGhostText('');
          }
        } catch {
          // AI service unavailable — silently fail, no ghost text
          setGhostText('');
        } finally {
          setIsFetching(false);
        }
      }, DEBOUNCE_MS);
    },
    [language],
  );

  /**
   * Accept the current ghost text (e.g., on Tab press).
   */
  const acceptGhostText = useCallback(() => {
    if (ghostText) {
      onAccept?.(ghostText);
      setGhostText('');
      lastCompletionRef.current = '';
    }
  }, [ghostText, onAccept]);

  /**
   * Dismiss the current ghost text (e.g., on keystroke or Escape).
   */
  const dismissGhostText = useCallback(() => {
    if (ghostText) {
      setGhostText('');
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
