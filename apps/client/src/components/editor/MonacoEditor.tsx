/**
 * MonacoEditor — Yjs-bound code editor component.
 *
 * Wraps @monaco-editor/react with:
 * - Yjs binding via y-monaco MonacoBinding
 * - Kodepad dark theme
 * - Language syncing from room settings
 * - Line-range lock enforcement (shading + edit prevention)
 * - Remote cursor decorations from awareness
 * - AI Ghost text completions (300ms debounce, Tab to accept)
 */
import { useEffect, useRef, useCallback, memo } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import type * as monacoEditor from 'monaco-editor';
import { MonacoBinding } from 'y-monaco';
import * as Y from 'yjs';
import type { WebsocketProvider } from 'y-websocket';
import type { RemoteUser } from '../../hooks/useAwareness';
import { useGhostText } from '../../hooks/useGhostText';

// ─── Kodepad Dark Theme ─────────────────────────────────────────

const KODEPAD_THEME = {
  base: 'vs-dark' as const,
  inherit: true,
  rules: [
    { token: 'comment', foreground: '#565f89' },
    { token: 'keyword', foreground: '#bb9af7' },
    { token: 'string', foreground: '#9ece6a' },
    { token: 'number', foreground: '#ff9e64' },
    { token: 'type', foreground: '#2ac3de' },
    { token: 'function', foreground: '#7aa2f7' },
    { token: 'variable', foreground: '#c0caf5' },
    { token: 'constant', foreground: '#ff9e64' },
    { token: 'operator', foreground: '#89ddff' },
  ],
  colors: {
    'editor.background': '#1a1b26',
    'editor.foreground': '#c0caf5',
    'editor.lineHighlightBackground': '#2a2b3e',
    'editorCursor.foreground': '#7c3aed',
    'editor.selectionBackground': '#3d59a1',
    'editor.inactiveSelectionBackground': '#3d59a180',
    'editorLineNumber.foreground': '#565f89',
    'editorLineNumber.activeForeground': '#c0caf5',
    'editor.selectionHighlightBackground': '#3d59a140',
    'editorBracketMatch.background': '#3d59a140',
    'editorBracketMatch.border': '#3d59a1',
    'editorGutter.background': '#1a1b26',
    'editorWidget.background': '#1f2133',
    'editorWidget.border': '#2a2b3e',
    'minimap.background': '#1a1b26',
    'editorGhostText.foreground': '#565f8980',
    'editorGhostText.border': '#565f8940',
  },
};

// ─── Lock Type ──────────────────────────────────────────────────

interface Lock {
  id: string;
  start_line: number;
  end_line: number;
  lock_type: 'hard' | 'soft';
  user_id: string;
  users?: { username: string | null; display_name: string | null } | null;
}

// ─── Props ──────────────────────────────────────────────────────

interface MonacoEditorProps {
  yDoc: Y.Doc | null;
  provider: WebsocketProvider | null;
  language: string;
  readOnly?: boolean;
  locks?: Lock[];
  remoteUsers?: RemoteUser[];
  filename?: string;
  onCodeChange?: (code: string) => void;
  enableGhostText?: boolean;
}

// ─── Component ──────────────────────────────────────────────────

function MonacoEditor({
  yDoc,
  provider,
  language,
  readOnly = false,
  locks = [],
  remoteUsers = [],
  filename = 'main',
  onCodeChange,
  enableGhostText = true,
}: MonacoEditorProps) {
  const editorRef = useRef<monacoEditor.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof monacoEditor | null>(null);
  const bindingRef = useRef<MonacoBinding | null>(null);
  const decorationsRef = useRef<string[]>([]);
  const cursorDecorationsRef = useRef<string[]>([]);
  const modelRef = useRef<monacoEditor.editor.ITextModel | null>(null);
  const disposablesRef = useRef<monacoEditor.IDisposable[]>([]);

  // ─── Ghost Text Hook ──────────────────────────────────────

  const handleGhostTextAccept = useCallback((completion: string) => {
    const editor = editorRef.current;
    if (!editor) return;
    const position = editor.getPosition();
    if (!position) return;

    editor.executeEdits('ghost-text', [
      {
        range: new monacoRef.current!.Range(
          position.lineNumber,
          position.column,
          position.lineNumber,
          position.column,
        ),
        text: completion,
      },
    ]);
  }, []);

  const {
    ghostText,
    isFetching: _isFetching,
    triggerCompletion,
    acceptGhostText,
    dismissGhostText,
  } = useGhostText({
    onAccept: handleGhostTextAccept,
    language,
  });

  // ─── Editor Mount ──────────────────────────────────────────

  const handleEditorMount: OnMount = useCallback((editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;

    // Define theme
    monaco.editor.defineTheme('kodepad-dark', KODEPAD_THEME);
    monaco.editor.setTheme('kodepad-dark');

    // Get or create the model
    const model = editor.getModel();
    modelRef.current = model;

    // Bind Yjs to Monaco if available
    if (yDoc && provider) {
      const ytext = yDoc.getText('code');
      const binding = new MonacoBinding(
        ytext,
        model!,
        new Set([provider.awareness]),
      );
      bindingRef.current = binding;
    }

    // Listen for content changes
    editor.onDidChangeModelContent(() => {
      if (onCodeChange) {
        onCodeChange(editor.getValue());
      }
    });

    // ─── Ghost Text Keyboard Handler ─────────────────────────

    // Tab to accept, Escape to dismiss
    const keyDisposable = editor.onKeyDown((e) => {
      if (e.keyCode === monaco.KeyCode.Tab && ghostTextRef.current) {
        e.preventDefault();
        acceptGhostTextRef.current();
        return;
      }
      if (e.keyCode === monaco.KeyCode.Escape && ghostTextRef.current) {
        dismissGhostTextRef.current();
        return;
      }
      // Any typing dismisses ghost text
      if (ghostTextRef.current && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const isChar = e.keyCode >= monaco.KeyCode.KeyA && e.keyCode <= monaco.KeyCode.KeyZ
          || (e.keyCode >= monaco.KeyCode.Digit0 && e.keyCode <= monaco.KeyCode.Digit9)
          || e.keyCode === monaco.KeyCode.Space
          || e.keyCode === monaco.KeyCode.Backspace
          || e.keyCode === monaco.KeyCode.Delete;
        if (isChar) {
          dismissGhostTextRef.current();
        }
      }
    });
    disposablesRef.current.push(keyDisposable);

    // ─── Ghost Text Provider (Inline Completion) ─────────────

    // Register inline completion provider for ghost text
    const completionProvider = monaco.languages.registerInlineCompletionsProvider(
      { pattern: '**' },
      {
        provideInlineCompletions: (model, position) => {
          const ghost = ghostTextRef.current;
          if (!ghost) return { items: [], suggestions: [] };

          const word = model.getWordUntilPosition(position);
          const range = new monaco.Range(
            position.lineNumber,
            word.startColumn,
            position.lineNumber,
            word.endColumn,
          );

          return {
            items: [
              {
                insertText: ghost,
                range,
                filterText: ghost.slice(0, 20),
                complete: ghost,
                // @ts-expect-error Monaco types may vary by version
                isGhost: true,
              },
            ],
          };
        },
        freeInlineCompletions: () => {},
      },
    );
    disposablesRef.current.push(completionProvider);
  }, [yDoc, provider, onCodeChange, language]);

  // External refs for callbacks (avoid stale closures)
  const ghostTextRef = useRef(ghostText);
  ghostTextRef.current = ghostText;
  const acceptGhostTextRef = useRef(acceptGhostText);
  acceptGhostTextRef.current = acceptGhostText;
  const dismissGhostTextRef = useRef(dismissGhostText);
  dismissGhostTextRef.current = dismissGhostText;

  // ─── Ghost Text Trigger on Content Change ─────────────────

  useEffect(() => {
    if (!enableGhostText || readOnly || !editorRef.current) return;

    const editor = editorRef.current;
    const disposable = editor.onDidChangeModelContent(() => {
      const position = editor.getPosition();
      if (!position) return;

      const model = editor.getModel();
      if (!model) return;

      // Get text before cursor for context
      const contextBefore = model.getValueInRange(
        new (monacoRef.current!.Range)(
          1, 1,
          position.lineNumber,
          position.column,
        ),
      );

      // Only trigger for reasonable-sized contexts
      if (contextBefore.length < 10 || contextBefore.length > 10000) return;

      triggerCompletion(contextBefore);
    });

    return () => disposable.dispose();
  }, [enableGhostText, readOnly, triggerCompletion]);

  // ─── Ghost Text Decoration ─────────────────────────────────

  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco) return;

    if (!ghostText) return;

    const position = editor.getPosition();
    if (!position) return;

    // Create a decoration that shows the ghost text
    const ghostRange = new monaco.Range(
      position.lineNumber,
      position.column,
      position.lineNumber,
      position.column,
    );

    // This triggers inline completion provider rendering
    // The InlineCompletionsProvider handles the visual rendering
  }, [ghostText]);

  // ─── Language Changes ──────────────────────────────────────

  useEffect(() => {
    const monaco = monacoRef.current;
    const model = modelRef.current;
    if (monaco && model) {
      monaco.editor.setModelLanguage(model, language);
    }
  }, [language]);

  // ─── Lock Decorations ─────────────────────────────────────

  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco || locks.length === 0) {
      if (decorationsRef.current.length > 0) {
        decorationsRef.current = editor?.deltaDecorations(decorationsRef.current, []) ?? [];
      }
      return;
    }

    const decorationDefs: monacoEditor.editor.IModelDeltaDecoration[] = locks.map((lock) => {
      const lockRange = new monaco.Range(
        lock.start_line,
        1,
        lock.end_line,
        Number.MAX_SAFE_INTEGER,
      );

      return {
        range: lockRange,
        options: {
          isWholeLine: true,
          className: 'line-lock-shade',
          linesDecorationsClassName: lock.lock_type === 'hard' ? 'lock-hard-gutter' : 'lock-soft-gutter',
          stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
        },
      };
    });

    decorationsRef.current = editor.deltaDecorations(decorationsRef.current, decorationDefs);
  }, [locks]);

  // ─── Lock Edit Prevention ─────────────────────────────────

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;

    const disposable = editor.onKeyDown((e) => {
      const position = editor.getPosition();
      if (!position) return;

      const isInLockedRange = locks.some(
        (lock) =>
          position.lineNumber >= lock.start_line &&
          position.lineNumber <= lock.end_line,
      );

      if (isInLockedRange && !readOnly) {
        const editKeys: monacoEditor.KeyCode[] = [];
        // Check for editing keys
        const isEditKey = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
        if (isEditKey) {
          const code = e.keyCode;
          // Alphanumeric range and common editing keys
          if ((code >= 0 && code <= 100) || code === 1 || code === 21 || code === 25) {
            e.preventDefault();
            e.stopPropagation();
          }
        }
      }
    });

    return () => disposable.dispose();
  }, [locks, readOnly]);

  // ─── Remote Cursor Decorations ────────────────────────────

  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco || remoteUsers.length === 0) {
      if (cursorDecorationsRef.current.length > 0) {
        cursorDecorationsRef.current = editor?.deltaDecorations(cursorDecorationsRef.current, []) ?? [];
      }
      return;
    }

    const decorationDefs: monacoEditor.editor.IModelDeltaDecoration[] = [];

    for (const user of remoteUsers) {
      if (!user.cursor) continue;

      const { anchor, head } = user.cursor;

      // Create cursor decoration
      const cursorRange = new monaco.Range(
        head.line + 1,
        head.ch + 1,
        head.line + 1,
        head.ch + 1,
      );

      decorationDefs.push({
        range: cursorRange,
        options: {
          className: `remote-cursor-${user.id}`,
          stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
        },
      });

      // Create selection decoration if anchor differs from head
      if (anchor.line !== head.line || anchor.ch !== head.ch) {
        const selStartLine = Math.min(anchor.line, head.line) + 1;
        const selStartCol = (anchor.line < head.line || (anchor.line === head.line && anchor.ch < head.ch))
          ? anchor.ch + 1
          : head.ch + 1;
        const selEndLine = Math.max(anchor.line, head.line) + 1;
        const selEndCol = (anchor.line > head.line || (anchor.line === head.line && anchor.ch > head.ch))
          ? anchor.ch + 1
          : head.ch + 1;

        const selectionRange = new monaco.Range(
          selStartLine,
          selStartCol,
          selEndLine,
          selEndCol,
        );

        decorationDefs.push({
          range: selectionRange,
          options: {
            inlineClassName: `remote-selection-${user.id}`,
            stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
          },
        });
      }
    }

    cursorDecorationsRef.current = editor.deltaDecorations(cursorDecorationsRef.current, decorationDefs);
  }, [remoteUsers]);

  // ─── Read-Only Updates ─────────────────────────────────────

  useEffect(() => {
    editorRef.current?.updateOptions({ readOnly });
  }, [readOnly]);

  // ─── Cleanup ───────────────────────────────────────────────

  useEffect(() => {
    return () => {
      if (bindingRef.current) {
        bindingRef.current.destroy();
        bindingRef.current = null;
      }
      disposablesRef.current.forEach((d) => d.dispose());
      disposablesRef.current = [];
    };
  }, []);

  // ─── Render ────────────────────────────────────────────────

  return (
    <div className="h-full w-full">
      <Editor
        defaultLanguage={language}
        defaultValue="// Start coding here..."
        theme="kodepad-dark"
        loading={
          <div className="flex h-full items-center justify-center bg-surface-950">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
          </div>
        }
        options={{
          fontSize: 14,
          fontFamily: "'JetBrains Mono', 'Fira Code', 'Cascadia Code', monospace",
          minimap: { enabled: false },
          lineNumbers: 'on',
          renderLineHighlight: 'line',
          scrollBeyondLastLine: false,
          automaticLayout: true,
          tabSize: 2,
          wordWrap: 'off',
          readOnly,
          cursorBlinking: 'smooth',
          cursorSmoothCaretAnimation: 'on',
          smoothScrolling: true,
          bracketPairColorization: { enabled: true },
          guides: { indentation: true, bracketPairs: true },
          padding: { top: 8 },
          suggestOnTriggerCharacters: true,
          quickSuggestions: true,
          folding: true,
          renderWhitespace: 'selection',
          'semanticHighlighting.enabled': true,
        }}
        onMount={handleEditorMount}
      />
    </div>
  );
}

export default memo(MonacoEditor);
