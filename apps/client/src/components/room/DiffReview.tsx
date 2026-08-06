/**
 * DiffReview — Monaco diff editor for contribution review.
 * Shows side-by-side diff of main doc vs shadow doc.
 * Owner can approve & merge or go back.
 */
import { useState } from 'react';
import { DiffEditor } from '@monaco-editor/react';
import type { DiffOnMount } from '@monaco-editor/react';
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
  for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);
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
  const [merging, setMerging] = useState(false);

  const handleEditorMount: DiffOnMount = (_editor, monaco) => {
    monaco.editor.defineTheme('kodepad-diff', {
      base: 'vs-dark',
      inherit: true,
      rules: [],
      colors: {
        'editor.background': '#0e1320',
        'diffEditor.insertedTextBackground': '#23863640',
        'diffEditor.removedTextBackground': '#da363640',
        'diffEditor.insertedLineBackground': '#23863620',
        'diffEditor.removedLineBackground': '#da363620',
        'diffEditor.border': '#1a2133',
      },
    });
    monaco.editor.setTheme('kodepad-diff');
  };

  async function handleApproveAndMerge() {
    setMerging(true);
    try {
      await onApprove(requestId);
      await new Promise((r) => setTimeout(r, 300));
      await onMerge();
    } finally {
      setMerging(false);
    }
  }

  const mainText = decodeYjsText(diff.main_state_base64);
  const shadowText = decodeYjsText(diff.shadow_state_base64);

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex h-9 items-center justify-between border-b border-surface-800/60 px-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1 text-xs text-surface-500 hover:text-white transition-colors"
          >
            <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none">
              <path d="M10 4l-4 4 4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Back
          </button>
          <span className="text-xs font-semibold text-surface-400">Diff Review</span>
        </div>

        <button
          type="button"
          onClick={handleApproveAndMerge}
          disabled={merging}
          className="rounded-lg bg-success px-3 py-1.5 text-xs font-semibold text-white hover:bg-success/80 disabled:opacity-50 transition-all active:scale-[0.95]"
        >
          {merging ? 'Merging...' : 'Approve & Merge'}
        </button>
      </div>

      {/* Diff editor */}
      <div className="flex-1">
        <DiffEditor
          height="100%"
          original={mainText || ''}
          modified={shadowText || ''}
          language="plaintext"
          theme="kodepad-diff"
          onMount={handleEditorMount}
          options={{
            fontSize: 13,
            fontFamily: "'JetBrains Mono', 'Fira Code', 'Cascadia Code', monospace",
            minimap: { enabled: false },
            readOnly: true,
            renderSideBySide: true,
            automaticLayout: true,
            scrollBeyondLastLine: false,
            wordWrap: 'off',
          } as any}
        />
      </div>
    </div>
  );
}
