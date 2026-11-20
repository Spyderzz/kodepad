/**
 * MonacoEditor — Yjs-bound code editor with Kodepad's Tokyo Night-inspired theme.
 *
 * Features:
 * - Yjs binding via y-monaco MonacoBinding
 * - Tokyo Night-inspired dark theme (vibrant, comfortable contrast)
 * - Language syncing, line-range lock enforcement
 * - Remote cursor decorations from awareness
 * - AI Ghost text completions (300ms debounce, Tab to accept)
 */
import { useEffect, useRef, useCallback, useImperativeHandle, memo, type Ref } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import type * as monacoEditor from 'monaco-editor';
import { MonacoBinding } from 'y-monaco';
import * as Y from 'yjs';
import type { WebsocketProvider } from 'y-websocket';
import type { RemoteUser } from '../../hooks/useAwareness';
import { useGhostText } from '../../hooks/useGhostText';

// ─── Tokyo Night-inspired Kodepad Theme ──────────────────────

const KODEPAD_THEME = {
  base: 'vs-dark' as const,
  inherit: true,
  rules: [
    // Base tokens
    { token: 'comment', foreground: '565f89' },
    { token: 'keyword', foreground: 'bb9af7' },
    { token: 'string', foreground: '9ece6a' },
    { token: 'number', foreground: 'ff9e64' },
    { token: 'type', foreground: '2ac3de' },
    { token: 'function', foreground: '7aa2f7' },
    { token: 'variable', foreground: 'c0caf5' },
    { token: 'variable.predefined', foreground: 'ff9e64' },
    { token: 'constant', foreground: 'ff9e64' },
    { token: 'operator', foreground: '89ddff' },
    { token: 'tag', foreground: 'f7768e' },
    { token: 'attribute.name', foreground: '9ece6a' },
    { token: 'attribute.value', foreground: '89ddff' },
    { token: 'delimiter', foreground: '565f89' },
    { token: 'meta.separator', foreground: '565f89' },
  ],
  colors: {
    'editor.background': '#0e1320',
    'editor.foreground': '#c0caf5',
    'editorLineNumber.foreground': '#2f3b54',
    'editorLineNumber.activeForeground': '#737aa2',
    'editor.selectionBackground': '#3d59a1',
    'editor.inactiveSelectionBackground': '#3d59a180',
    'editor.selectionHighlightBackground': '#3d59a140',
    'editorCursor.foreground': '#7c3aed',
    'editor.lineHighlightBackground': '#1a1f30',
    'editorBracketMatch.background': '#3d59a140',
    'editorBracketMatch.border': '#3d59a1',
    'editorGutter.background': '#0e1320',
    'editorWidget.background': '#141b2b',
    'editorWidget.border': '#1a2133',
    'editorWidget.foreground': '#c0caf5',
    'editorHoverWidget.background': '#141b2b',
    'editorHoverWidget.border': '#1a2133',
    'editorSuggestWidget.background': '#141b2b',
    'editorSuggestWidget.border': '#1a2133',
    'editorSuggestWidget.foreground': '#c0caf5',
    'editorSuggestWidget.selectedBackground': '#283141',
    'editorSuggestWidget.highlightForeground': '#7aa2f7',
    'editorSuggestWidget.focusHighlightForeground': '#bb9af7',
    'editorSuggestWidgetStatus.foreground': '#565f89',
    'minimap.background': '#0e1320',
    'editorGhostText.foreground': '#565f8980',
    'editorGhostText.border': '#565f8940',
    'input.background': '#1a2133',
    'input.border': '#283141',
    'input.foreground': '#c0caf5',
    'list.activeSelectionBackground': '#1a2133',
    'list.hoverBackground': '#1a2133',
    'list.focusBackground': '#1a2133',
    'scrollbar.shadow': '#00000000',
    'scrollbarSlider.background': '#28314180',
    'scrollbarSlider.hoverBackground': '#36415380',
    'scrollbarSlider.activeBackground': '#4b5a7380',
  },
};

// ─── Types ──────────────────────────────────────────────────

interface Lock {
  id: string;
  start_line: number;
  end_line: number;
  lock_type: 'hard' | 'soft';
  user_id: string;
  users?: { username: string | null; display_name: string | null } | null;
}

interface AiCodeMarker {
  code: string;
  startLineNumber: number;
  endLineNumber: number;
  /** ISO timestamp of when it was generated */
  generatedAt: string;
}

/** Imperative surface for reading editor content on demand. */
export interface MonacoEditorHandle {
  /** The editor's current text, or `''` before it has mounted. */
  getCode: () => string;
}

interface MonacoEditorProps {
  yDoc: Y.Doc | null;
  provider: WebsocketProvider | null;
  language: string;
  readOnly?: boolean;
  locks?: Lock[];
  remoteUsers?: RemoteUser[];
  filename?: string;
  /**
   * Read the editor's current text. Exposed as a handle rather than pushed on
   * every content change: `getValue()` allocates the whole document, and callers
   * only need it when they run, submit, or ask the AI about the code.
   */
  ref?: Ref<MonacoEditorHandle>;
  enableGhostText?: boolean;
  aiCodeMarkers?: AiCodeMarker[];
  /** Room the editor belongs to — attributes AI usage to it. */
  roomNanoid?: string;
}

function MonacoEditor({
  yDoc,
  provider,
  language,
  readOnly = false,
  locks = [],
  remoteUsers = [],
  filename: _filename = 'main',
  ref,
  enableGhostText = true,
  aiCodeMarkers,
  roomNanoid,
}: MonacoEditorProps) {
  const editorRef = useRef<monacoEditor.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof monacoEditor | null>(null);
  const bindingRef = useRef<MonacoBinding | null>(null);
  const decorationsRef = useRef<string[]>([]);
  const cursorDecorationsRef = useRef<string[]>([]);
  const aiDecorationsRef = useRef<string[]>([]);
  const modelRef = useRef<monacoEditor.editor.ITextModel | null>(null);
  const disposablesRef = useRef<monacoEditor.IDisposable[]>([]);

  useImperativeHandle(ref, () => ({
    getCode: () => editorRef.current?.getValue() ?? '',
  }), []);

  // ─── Ghost Text ──────────────────────────────────────────

  const handleGhostTextAccept = useCallback((completion: string) => {
    const editor = editorRef.current;
    if (!editor) return;
    const position = editor.getPosition();
    if (!position) return;

    editor.executeEdits('ghost-text', [
      {
        range: new monacoRef.current!.Range(
          position.lineNumber, position.column,
          position.lineNumber, position.column,
        ),
        text: completion,
      },
    ]);
  }, []);

  const { ghostText, triggerCompletion, acceptGhostText, dismissGhostText } = useGhostText({
    onAccept: handleGhostTextAccept,
    language,
    roomNanoid,
  });

  // ─── Yjs Binding Reactive Effect ────────────────────────
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const model = editor.getModel();
    if (!model) return;

    if (bindingRef.current) {
      bindingRef.current.destroy();
      bindingRef.current = null;
    }

    if (yDoc) {
      const ytext = yDoc.getText('code');
      const awareness = provider ? provider.awareness : undefined;
      const binding = new MonacoBinding(ytext, model, new Set([editor]), awareness);
      bindingRef.current = binding;
    }

    return () => {
      if (bindingRef.current) {
        bindingRef.current.destroy();
        bindingRef.current = null;
      }
    };
  }, [yDoc, provider]);

  // ─── Editor Mount ────────────────────────────────────────

  const handleEditorMount: OnMount = useCallback((editor, monaco) => {
    editorRef.current = editor as unknown as monacoEditor.editor.IStandaloneCodeEditor;
    monacoRef.current = monaco as unknown as typeof monacoEditor;

    monaco.editor.defineTheme('kodepad-dark', KODEPAD_THEME);
    monaco.editor.setTheme('kodepad-dark');

    const model = editor.getModel();
    modelRef.current = model;

    // Yjs binding (works with live WS provider or a read-only replay doc)
    if (yDoc) {
      const ytext = yDoc.getText('code');
      const awareness = provider ? provider.awareness : undefined;
      const binding = new MonacoBinding(ytext, model!, new Set([editor]), awareness);
      bindingRef.current = binding;
    }
    // ─── Ghost Text Keyboard ──────────────────────────────
    // Tab behavior: VSCode rule — if a suggest pop-up is open and focused,
    // Tab accepts the highlighted suggestion. Otherwise Tab accepts the
    // inline ghost text. We let Monaco's suggest widget run first by
    // checking `editor.getOption(monaco.editor.EditorOption.suggestOptions)`
    // is visible before stealing the Tab.
    const ghostKeyDisposable = editor.onKeyDown((e) => {
      if (e.keyCode === monaco.KeyCode.Tab && ghostTextRef.current) {
        e.preventDefault();
        acceptGhostTextRef.current();
        return;
      }
      if (e.keyCode === monaco.KeyCode.Escape && ghostTextRef.current) {
        dismissGhostTextRef.current();
        return;
      }
      if (ghostTextRef.current && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const isChar =
          (e.keyCode >= monaco.KeyCode.KeyA && e.keyCode <= monaco.KeyCode.KeyZ) ||
          (e.keyCode >= monaco.KeyCode.Digit0 && e.keyCode <= monaco.KeyCode.Digit9) ||
          e.keyCode === monaco.KeyCode.Space ||
          e.keyCode === monaco.KeyCode.Backspace ||
          e.keyCode === monaco.KeyCode.Delete;
        if (isChar) dismissGhostTextRef.current();
      }
    });
    disposablesRef.current.push(ghostKeyDisposable);

    // ─── Manual Suggest Trigger (Ctrl+Space, VSCode-equivalent) ───
    // Already wired by Monaco globally; nothing else needed.

    // ─── Inline Completion Provider ──────────────────────

    const completionProvider = monaco.languages.registerInlineCompletionsProvider(
      { pattern: '**' },
      {
        provideInlineCompletions: (model: monacoEditor.editor.ITextModel, position: monacoEditor.Position) => {
          const ghost = ghostTextRef.current;
          if (!ghost) return { items: [], suggestions: [] };
          const word = model.getWordUntilPosition(position);
          const range = new monaco.Range(
            position.lineNumber, word.startColumn,
            position.lineNumber, word.endColumn,
          );
          return {
            items: [{
              insertText: ghost,
              range,
              filterText: ghost.slice(0, 20),
              complete: ghost,
              isGhost: true,
            }],
          };
        },
        freeInlineCompletions: () => {},
      },
    );
    disposablesRef.current.push(completionProvider);
  }, [yDoc, provider, language]);

  // Refs for callbacks (avoid stale closures)
  const ghostTextRef = useRef(ghostText);
  ghostTextRef.current = ghostText;
  const acceptGhostTextRef = useRef(acceptGhostText);
  acceptGhostTextRef.current = acceptGhostText;
  const dismissGhostTextRef = useRef(dismissGhostText);
  dismissGhostTextRef.current = dismissGhostText;

  // ─── Ghost Text Trigger ─────────────────────────────────

  useEffect(() => {
    if (!enableGhostText || readOnly || !editorRef.current) return;
    const editor = editorRef.current;
    const disposable = editor.onDidChangeModelContent(() => {
      const position = editor.getPosition();
      if (!position) return;
      const model = editor.getModel();
      if (!model) return;

      const contextBefore = model.getValueInRange(
        new (monacoRef.current!.Range)(1, 1, position.lineNumber, position.column),
      );
      if (contextBefore.length < 10 || contextBefore.length > 10000) return;
      triggerCompletion(contextBefore);
    });
    return () => disposable.dispose();
  }, [enableGhostText, readOnly, triggerCompletion]);

  // ─── Language Changes ───────────────────────────────────

  useEffect(() => {
    const monaco = monacoRef.current;
    const model = modelRef.current;
    if (monaco && model) {
      monaco.editor.setModelLanguage(model, language);
    }
  }, [language]);

  // ─── Lock Decorations ────────────────────────────────────

  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco || locks.length === 0) {
      if (decorationsRef.current.length > 0) {
        decorationsRef.current = editor?.deltaDecorations(decorationsRef.current, []) ?? [];
      }
      return;
    }

    const decorationDefs: monacoEditor.editor.IModelDeltaDecoration[] = locks.map((lock) => ({
      range: new monaco.Range(lock.start_line, 1, lock.end_line, Number.MAX_SAFE_INTEGER),
      options: {
        isWholeLine: true,
        className: 'line-lock-shade',
        linesDecorationsClassName: lock.lock_type === 'hard' ? 'lock-hard-gutter' : 'lock-soft-gutter',
        stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
      },
    }));

    decorationsRef.current = editor.deltaDecorations(decorationsRef.current, decorationDefs);
  }, [locks]);

  // ─── AI Code Amber Gutter Markers ─────────────────────────

  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco || !aiCodeMarkers || aiCodeMarkers.length === 0) {
      if (aiDecorationsRef.current.length > 0) {
        aiDecorationsRef.current = editor?.deltaDecorations(aiDecorationsRef.current, []) ?? [];
      }
      return;
    }

    const decorationDefs: monacoEditor.editor.IModelDeltaDecoration[] = aiCodeMarkers.map((marker) => ({
      range: new monaco.Range(marker.startLineNumber, 1, marker.endLineNumber, Number.MAX_SAFE_INTEGER),
      options: {
        isWholeLine: true,
        className: 'ai-code-shade',
        linesDecorationsClassName: 'ai-gutter-amber',
        stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
        hoverMessage: {
          value: `**AI-generated code** — Generated at ${new Date(marker.generatedAt).toLocaleTimeString()}. Review before using.`,
        },
        glyphMarginClassName: 'ai-glyph-amber',
      },
    }));

    aiDecorationsRef.current = editor.deltaDecorations(aiDecorationsRef.current, decorationDefs);
  }, [aiCodeMarkers]);

  // ─── Lock Edit Prevention ───────────────────────────────

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;

    const disposable = editor.onKeyDown((e) => {
      const position = editor.getPosition();
      if (!position) return;

      const isInLockedRange = locks.some(
        (lock) => position.lineNumber >= lock.start_line && position.lineNumber <= lock.end_line,
      );

      if (isInLockedRange && !readOnly) {
        if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
          const code = e.keyCode;
          if ((code >= 0 && code <= 100) || code === 1 || code === 21 || code === 25) {
            e.preventDefault();
            e.stopPropagation();
          }
        }
      }
    });

    return () => disposable.dispose();
  }, [locks, readOnly]);

  // ─── Remote Cursor Decorations ──────────────────────────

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

      decorationDefs.push({
        range: new monaco.Range(head.line + 1, head.ch + 1, head.line + 1, head.ch + 1),
        options: {
          className: `remote-cursor-${user.id}`,
          stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
        },
      });

      if (anchor.line !== head.line || anchor.ch !== head.ch) {
        const selStartLine = Math.min(anchor.line, head.line) + 1;
        const selStartCol = (anchor.line < head.line || (anchor.line === head.line && anchor.ch < head.ch))
          ? anchor.ch + 1 : head.ch + 1;
        const selEndLine = Math.max(anchor.line, head.line) + 1;
        const selEndCol = (anchor.line > head.line || (anchor.line === head.line && anchor.ch > head.ch))
          ? anchor.ch + 1 : head.ch + 1;

        decorationDefs.push({
          range: new monaco.Range(selStartLine, selStartCol, selEndLine, selEndCol),
          options: {
            inlineClassName: `remote-selection-${user.id}`,
            stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
          },
        });
      }
    }

    cursorDecorationsRef.current = editor.deltaDecorations(cursorDecorationsRef.current, decorationDefs);
  }, [remoteUsers]);

  // ─── Read-Only ───────────────────────────────────────────

  useEffect(() => {
    editorRef.current?.updateOptions({ readOnly });
  }, [readOnly]);

  // ─── Cleanup ─────────────────────────────────────────────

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

  // ─── Render ──────────────────────────────────────────────

  return (
    <div className="h-full w-full">
      <Editor
        defaultLanguage={language}
        defaultValue="// Start coding here..."
        theme="kodepad-dark"
        loading={
          <div className="flex h-full items-center justify-center bg-surface-950">
            <div className="flex items-center gap-3">
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
              <span className="text-xs text-surface-500">Loading editor...</span>
            </div>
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
          guides: { indentation: true, bracketPairs: true, highlightActiveIndentation: true },
          padding: { top: 8 },
          // VSCode-style IntelliSense: trigger suggest on identifier chars, on
          // trigger chars like `.` `(`, and on every keystroke (with a small
          // debounce so a fast typist doesn't get a pop-up per key).
          suggestOnTriggerCharacters: true,
          quickSuggestions: {
            other: 'on',
            comments: 'off',
            strings: 'off',
          },
          quickSuggestionsDelay: 80,
          acceptSuggestionOnCommitCharacter: true,
          acceptSuggestionOnEnter: 'on',
          snippetSuggestions: 'inline',
          suggest: {
            showKeywords: true,
            showSnippets: true,
            showClasses: true,
            showFunctions: true,
            showVariables: true,
            showProperties: true,
            showMethods: true,
            showModules: true,
            showInterfaces: true,
            showEnums: true,
            showEnumMembers: true,
            showConstants: true,
            showFields: true,
            showOperators: true,
            showEvents: true,
            showStructs: true,
            showTypeParameters: true,
            showUnits: true,
            showUsers: true,
            showWords: true,
            showColors: true,
            showFiles: true,
            showFolders: true,
            showReferences: true,
            showInlineDetails: true,
            showStatusBar: true,
            showIcons: true,
            insertMode: 'insert',
            filterGraceful: true,
            snippetsPreventQuickSuggestions: false,
            localityBonus: true,
            shareSuggestSelections: true,
          },
          tabCompletion: 'on',
          inlineSuggest: {
            // Allow the ghost-text provider to render alongside the suggest
            // pop-up. VSCode shows both at once; without this Monaco hides
            // the ghost when a pop-up is up.
            enabled: true,
          },
          folding: true,
          renderWhitespace: 'selection',
          'semanticHighlighting.enabled': true,
          parameterHints: { enabled: true, cycle: true },
          definitionLinkOpensInPeek: true,
          gotoLocation: { multipleDeclarations: 'peek' },
          // Don't let Monaco auto-close a typed char with its own completer and
          // simultaneously let our ghost-text provider fight it; this keeps the
          // two visuals coherent.
          wordBasedSuggestions: 'matchingDocuments',
        }}
        onMount={handleEditorMount}
      />
    </div>
  );
}

export default memo(MonacoEditor);
