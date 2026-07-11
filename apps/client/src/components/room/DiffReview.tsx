/**
 * DiffReview — Monaco diff editor for contribution review
 *
 * Shows side-by-side diff of main doc (original) vs shadow doc (changes).
 * Owner can approve merge or go back.
 */
import { useState, useRef } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import type * as monacoEditor from 'monaco-editor';
import * as Y from 'yjs';
import type { ContributionDiff } from '@kodepad/shared';

interface DiffReviewProps {
  diff: ContributionDiff;
  requestId: string;
  onMerge: () => void;
  onClose: () => void;
  onApprove: (requestId: string) => Promise<void>;
}

function decodeBase64(base64: string): Uint8Array {
  const binaryStr = atob(base64);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return bytes;
}

function decodeYjsText(base64: string): string {
  try {
    const update = decodeBase64(base64);
    const doc = new Y.Doc();
    Y.applyUpdate(doc, update);
    const text = doc.getText('code').toString();
    doc.destroy();
    return text;
  } catch {
    return '// Error decoding document state';
  }
}

export function DiffReview({ diff, requestId, onMerge, onClose, onApprove }: DiffReviewProps) {
  const editorRef = useRef<monacoEditor.editor.IStandaloneDiffEditor | null>(null);
  const [merging, setMerging] = useState(false);

  const handleEditorMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;

    monaco.editor.defineTheme('kodepad-diff', {
      base: 'vs-dark',
      inherit: true,
      rules: [],
      colors: {
        'editor.background': '#1a1b26',
        'diffEditor.insertedTextBackground': '#23863640',
        'diffEditor.removedTextBackground': '#da363640',
        'diffEditor.insertedLineBackground': '#23863620',
        'diffEditor.removedLineBackground': '#da363620',
      },
    });
    monaco.editor.setTheme('kodepad-diff');

    const mainText = decodeYjsText(diff.main_state_base64);
    const shadowText = decodeYjsText(diff.shadow_state_base64);

    const originalModel = monaco.editor.createModel(mainText || '', 'plaintext');
    const modifiedModel = monaco.editor.createModel(shadowText || '', 'plaintext');

    editor.setModel({
      original: originalModel,
      modified: modifiedModel,
    });
  };

  async function handleApproveAndMerge() {
    setMerging(true);
    try {
      await onApprove(requestId);
      await new Promise((r) => setTimeout(r, 300)); // brief delay for shadow setup
      await onMerge();
    } finally {
      setMerging(false);
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-9 items-center justify-between border-b border-surface-800 px-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-surface-500 hover:text-white transition-colors"
          >
            ← Back
          </button>
          <span className="text-xs font-medium text-surface-400">Diff Review</span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleApproveAndMerge}
            disabled={merging}
            className="rounded bg-green-700 px-3 py-1 text-xs font-medium text-white hover:bg-green-600 disabled:opacity-50 transition-colors"
          >
            {merging ? 'Merging...' : 'Approve & Merge'}
          </button>
        </div>
      </div>

      <div className="flex-1">
        <Editor
          height="100%"
          theme="kodepad-diff"
          onMount={handleEditorMount}
          options={{
            fontSize: 13,
            minimap: { enabled: false },
            readOnly: true,
            renderSideBySide: true,
            automaticLayout: true,
            scrollBeyondLastLine: false,
            wordWrap: 'off',
          }}
        />
      </div>
    </div>
  );
}
