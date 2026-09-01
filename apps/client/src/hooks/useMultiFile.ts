/**
 * useMultiFile — VFS-aware multi-file state for the editor.
 */
import { useState, useCallback, useRef, useEffect } from 'react';
import * as Y from 'yjs';
import { apiPost, apiDelete } from '../services/api';

export interface VfsEntry {
  path: string;
  language: string;
  dirty?: boolean;
}

interface UseMultiFileOptions {
  nanoid: string | undefined;
  yDoc: Y.Doc | null;
}

interface UseMultiFileReturn {
  files: VfsEntry[];
  currentFile: string | null;
  openFile: (path: string) => void;
  closeFile: (path: string) => void;
  createFile: (path: string) => Promise<void>;
  deleteFile: (path: string) => Promise<void>;
  setCurrentFile: (path: string | null) => void;
  markDirty: (path: string, dirty: boolean) => void;
  getYText: (path: string) => Y.Text;
}

export function useMultiFile({ nanoid, yDoc }: UseMultiFileOptions): UseMultiFileReturn {
  const [files, setFiles] = useState<VfsEntry[]>([]);
  const [currentFile, setCurrentFile] = useState<string | null>(null);
  const openFilesRef = useRef<Set<string>>(new Set());

  // Observe Yjs VFS map changes from other clients
  useEffect(() => {
    if (!yDoc) return;
    const vfs = yDoc.getMap('vfs');

    const updateFilesFromVfs = () => {
      const keys = Array.from(vfs.keys());
      if (keys.length === 0) {
        openFilesRef.current.clear();
        setFiles([]);
        return;
      }

      // Ensure open files list includes remote files if we don't have local open files yet,
      // or synchronize existing open files with valid VFS keys
      setFiles((prev) => {
        const prevMap = new Map(prev.map((f) => [f.path, f]));
        const updated: VfsEntry[] = [];
        const validKeys = new Set(keys);

        // Keep openFilesRef clean of deleted keys
        for (const openPath of openFilesRef.current) {
          if (!validKeys.has(openPath)) {
            openFilesRef.current.delete(openPath);
          }
        }

        for (const path of keys) {
          const existing = prevMap.get(path);
          if (existing) {
            updated.push(existing);
          } else {
            updated.push({ path, language: detectLanguage(path), dirty: false });
          }
          openFilesRef.current.add(path);
        }

        return updated;
      });
    };

    updateFilesFromVfs();
    vfs.observe(updateFilesFromVfs);

    return () => {
      vfs.unobserve(updateFilesFromVfs);
    };
  }, [yDoc]);

  // Get or create a YText for a given file path
  const getYText = useCallback((path: string): Y.Text => {
    if (!yDoc) return new Y.Text(); // fallback
    const vfs = yDoc.getMap('vfs');
    let ytext = vfs.get(path) as Y.Text | undefined;
    if (!ytext) {
      ytext = new Y.Text('');
      vfs.set(path, ytext);
    }
    return ytext;
  }, [yDoc]);

  // Open a file (add to open files list)
  const openFile = useCallback((path: string) => {
    if (!openFilesRef.current.has(path)) {
      openFilesRef.current.add(path);
      setFiles((prev) => [...prev, { path, language: detectLanguage(path), dirty: false }]);
    }
    setCurrentFile(path);
  }, []);

  // Self-heal: if currentFile was removed (closed/deleted), switch to the first remaining file
  useEffect(() => {
    if (currentFile && !files.some((f) => f.path === currentFile)) {
      setCurrentFile(files.length > 0 ? files[0].path : null);
    }
  }, [files, currentFile]);

  // Close a file tab
  const closeFile = useCallback((path: string) => {
    openFilesRef.current.delete(path);
    setFiles((prev) => prev.filter((f) => f.path !== path));
  }, []);

  // Create a new file via API + Yjs
  const createFile = useCallback(async (path: string) => {
    if (!nanoid) return;
    await apiPost(`/rooms/${nanoid}/vfs/files`, { path, language: detectLanguage(path) });
    // Open it automatically
    openFile(path);
  }, [nanoid, openFile]);

  // Delete a file
  const deleteFile = useCallback(async (path: string) => {
    if (!nanoid) return;
    await apiDelete(`/rooms/${nanoid}/vfs/files/${encodeURIComponent(path)}`);
    openFilesRef.current.delete(path);
    // Remove from Yjs VFS
    if (yDoc) {
      const vfs = yDoc.getMap('vfs');
      vfs.delete(path);
    }
    setFiles((prev) => prev.filter((f) => f.path !== path));
  }, [nanoid, yDoc]);

  // Mark a file as dirty/clean
  const markDirty = useCallback((path: string, dirty: boolean) => {
    setFiles((prev) => prev.map((f) => f.path === path ? { ...f, dirty } : f));
  }, []);

  return { files, currentFile, openFile, closeFile, createFile, deleteFile, setCurrentFile, markDirty, getYText };
}

function detectLanguage(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  const langMap: Record<string, string> = {
    ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript',
    py: 'python', rs: 'rust', go: 'go', java: 'java',
    rb: 'ruby', php: 'php', cs: 'csharp', cpp: 'cpp', c: 'c',
    json: 'json', md: 'markdown', html: 'html', css: 'css',
  };
  return langMap[ext] ?? 'plaintext';
}
