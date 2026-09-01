/**
 * DiffReview — Monaco diff editor for contribution review.
 * Shows side-by-side diff of main doc vs shadow doc.
 * Supports both single-file and multi-file VFS workspaces.
 * Owner can approve & merge or go back.
 */
import { useState, useMemo } from 'react';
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

interface DecodedDocState {
  code: string;
  vfsFiles: Record<string, string>;
}

function decodeYjsDoc(base64: string): DecodedDocState {
  try {
    const update = decodeBase64(base64);
    const doc = new Y.Doc();
    Y.applyUpdate(doc, update);
    const code = doc.getText('code').toString();
    const vfs = doc.getMap('vfs');
    const vfsFiles: Record<string, string> = {};
    for (const key of vfs.keys()) {
      const val = vfs.get(key);
      if (val instanceof Y.Text) {
        vfsFiles[key] = val.toString();
      } else if (typeof val === 'string') {
        vfsFiles[key] = val;
      }
    }
    doc.destroy();
    return { code, vfsFiles };
  } catch {
    return { code: '// Error decoding document state', vfsFiles: {} };
  }
}

export function DiffReview({ diff, requestId, onMerge, onClose, onApprove }: DiffReviewProps) {
  const [merging, setMerging] = useState(false);

  const mainState = useMemo(() => decodeYjsDoc(diff.main_state_base64), [diff.main_state_base64]);
  const shadowState = useMemo(() => decodeYjsDoc(diff.shadow_state_base64), [diff.shadow_state_base64]);

  const allVfsKeys = useMemo(() => {
    const keys = new Set([...Object.keys(mainState.vfsFiles), ...Object.keys(shadowState.vfsFiles)]);
    return Array.from(keys);
  }, [mainState, shadowState]);

  const isMultiFile = allVfsKeys.length > 0;
  const [selectedFile, setSelectedFile] = useState<string>(() => allVfsKeys[0] ?? '');

  const activeFile = (selectedFile && allVfsKeys.includes(selectedFile)) ? selectedFile : (allVfsKeys[0] ?? '');

  const mainText = isMultiFile
    ? (mainState.vfsFiles[activeFile] ?? '')
    : mainState.code;

  const shadowText = isMultiFile
    ? (shadowState.vfsFiles[activeFile] ?? '')
    : shadowState.code;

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
      await onMerge();
    } finally {
      setMerging(false);
    }
  }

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
          {isMultiFile && (
            <select
              value={activeFile}
              onChange={(e) => setSelectedFile(e.target.value)}
              className="ml-2 rounded bg-surface-800 px-2 py-0.5 text-xs text-white border border-surface-700 outline-none"
            >
              {allVfsKeys.map((file) => (
                <option key={file} value={file}>
                  {file}
                </option>
              ))}
            </select>
          )}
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
