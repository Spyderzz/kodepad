/**
 * useRecording — React hook for session recording playback.
 *
 * Fetches recording segments from the API, downloads and decompresses
 * them from DigitalOcean Spaces proxy, then replays Yjs updates
 * into a fresh Y.Doc for timeline scrubbing.
 */
import { useState, useEffect, useCallback } from 'react';
import * as Y from 'yjs';
import { apiGet } from '../services/api';

// ─── Browser Gzip Decompression ──────────────────────────────

async function decompressGzipBrowser(data: Uint8Array): Promise<Uint8Array> {
  const stream = new ReadableStream({
    start(controller) {
      const blob = new Blob([data as unknown as ArrayBuffer], { type: 'application/gzip' });
      const reader = blob.stream().getReader();
      async function pump() {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          controller.enqueue(value);
        }
        controller.close();
      }
      pump();
    }
  });

  const decompressionStream = new DecompressionStream('gzip');
  const decompressedStream = stream.pipeThrough(decompressionStream);
  const chunks: Uint8Array[] = [];
  const reader = decompressedStream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  const totalLength = chunks.reduce((sum, c) => sum + c.length, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

// ─── Segment Binary Format Parser ─────────────────────────────

/**
 * Parse the binary recording segment format:
 * [4-byte BE update_length][update_bytes][4-byte BE length][bytes]...
 *
 * Returns an array of individual Yjs update Uint8Arrays.
 */
function parseRawYjsUpdates(data: Uint8Array): Uint8Array[] {
  const updates: Uint8Array[] = [];
  let offset = 0;

  while (offset + 4 <= data.length) {
    const view = new DataView(data.buffer, data.byteOffset + offset, 4);
    const length = view.getUint32(0, false); // Big-endian
    offset += 4;

    if (length === 0 || offset + length > data.length) break;

    const updateBytes = data.slice(offset, offset + length);
    updates.push(updateBytes);
    offset += length;
  }

  return updates;
}

// ─── Types ───────────────────────────────────────────────────

interface RecordingSegment {
  segment_index: number;
  start_timestamp: string;
  end_timestamp: string;
  spaces_object_key: string;
  update_count: number;
  compressed_size_bytes: number;
}

interface RecordingMeta {
  total_segments: number;
  total_updates: number;
  duration_ms: number;
  started_at: string | null;
  ended_at: string | null;
}

// ─── Hook ────────────────────────────────────────────────────

export function useRecording(roomNanoid: string) {
  const [segments, setSegments] = useState<RecordingSegment[]>([]);
  const [meta, setMeta] = useState<RecordingMeta | null>(null);
  const [loading, setLoading] = useState(false);
  const [playbackDoc, setPlaybackDoc] = useState<Y.Doc | null>(null);
  const [playbackProgress, setPlaybackProgress] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [error, setError] = useState<string | null>(null);

  // ── Load segment list ────────────────────────────────────
  const loadSegments = useCallback(async (fromTs?: number, toTs?: number) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (fromTs) params.set('from_ts', String(fromTs));
      if (toTs) params.set('to_ts', String(toTs));
      params.set('limit', '200');

      const data = await apiGet<RecordingSegment[]>(`/rooms/${roomNanoid}/recording/segments?${params}`);
      setSegments(data ?? []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [roomNanoid]);

  // ── Load metadata ────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    apiGet<RecordingMeta>(`/rooms/${roomNanoid}/recording/meta`)
      .then(data => {
        if (!cancelled) setMeta(data ?? null);
      })
      .catch(err => {
        if (!cancelled) setError(err.message);
      });
    return () => { cancelled = true; };
  }, [roomNanoid]);

  // ── Replay a time range into a fresh Y.Doc ──────────────
  const replayRange = useCallback(async (_fromTs: number, _toTs: number): Promise<Y.Doc | null> => {
    setError(null);
    const doc = new Y.Doc();

    // Filter segments that overlap with the time range
    const relevantSegments = segments.filter(s =>
      // Segment ends after fromTs AND starts before toTs
      new Date(s.end_timestamp).getTime() >= _fromTs &&
      new Date(s.start_timestamp).getTime() <= _toTs
    );

    // Sort by segment_index ascending
    relevantSegments.sort((a, b) => a.segment_index - b.segment_index);

    for (const seg of relevantSegments) {
      try {
        // Download compressed segment via Spaces proxy
        const response = await fetch(`/api/v1/spaces/${seg.spaces_object_key}`);
        if (!response.ok) {
          // eslint-disable-next-line no-console
          console.warn(`Failed to download segment ${seg.segment_index}`);
          continue;
        }
        const compressed = await response.arrayBuffer();

        // Decompress gzip
        const decompressed = await decompressGzipBrowser(new Uint8Array(compressed));

        // Parse individual Yjs updates from the binary format
        const rawUpdates = parseRawYjsUpdates(decompressed);

        // Apply each update to the replay document
        for (const update of rawUpdates) {
          try {
            Y.applyUpdate(doc, update);
          } catch (applyErr) {
            // eslint-disable-next-line no-console
            console.warn(`Failed to apply Yjs update in segment ${seg.segment_index}:`, applyErr);
          }
        }
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn(`Failed to process segment ${seg.segment_index}:`, err);
      }
    }

    setPlaybackDoc(doc);
    return doc;
  }, [segments]);

  return {
    segments,
    meta,
    loading,
    playbackDoc,
    playbackProgress,
    isPlaying,
    playbackSpeed,
    error,
    loadSegments,
    replayRange,
    setIsPlaying,
    setPlaybackSpeed,
    setPlaybackProgress,
  };
}
