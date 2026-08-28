/**
 * useRecording — React hook for session recording playback.
 *
 * Fetches recording segments from the API, downloads and decompresses
 * them directly from DigitalOcean Spaces using the short-lived signed URLs the
 * segment list carries, then replays Yjs updates into a fresh Y.Doc for timeline
 * scrubbing. The `/api/v1/spaces/*` proxy remains the fallback.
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

/** Gzip's magic number, so a body something already inflated is not inflated twice. */
function isGzip(data: Uint8Array): boolean {
  return data.length >= 2 && data[0] === 0x1f && data[1] === 0x8b;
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
  /**
   * Signed URL that reads the segment straight out of Spaces, valid for fifteen
   * minutes from when the list was fetched. Null when the server could not sign it.
   */
  download_url?: string | null;
  url_expires_at?: string | null;
}

interface RecordingMeta {
  total_segments: number;
  total_updates: number;
  duration_ms: number;
  started_at: string | null;
  ended_at: string | null;
}

// ─── Segment Download ────────────────────────────────────────

/**
 * How many segments to have in flight at once. Spaces speaks HTTP/2, so these
 * share one connection; the cap is here to keep a 200-segment scrub from opening
 * 200 requests in the same tick, not because the transport needs it.
 */
const FETCH_CONCURRENCY = 6;

/**
 * Fetch a segment's compressed bytes, direct from Spaces where possible.
 *
 * The signed URL bypasses the server entirely. The proxy is still tried after it,
 * because a URL can outlive its fifteen minutes, a bucket may not have CORS
 * configured, and the server may have failed to sign that particular segment.
 */
async function downloadSegment(segment: RecordingSegment): Promise<Uint8Array | null> {
  if (segment.download_url) {
    try {
      const direct = await fetch(segment.download_url);
      if (direct.ok) return new Uint8Array(await direct.arrayBuffer());
    } catch {
      // Fall through to the proxy.
    }
  }

  try {
    const proxied = await fetch(`/api/v1/spaces/${segment.spaces_object_key}`);
    if (proxied.ok) return new Uint8Array(await proxied.arrayBuffer());
  } catch {
    // Reported by the caller as a skipped segment.
  }

  return null;
}

/** Download one segment and decode it into the Yjs updates it holds. */
async function fetchSegmentUpdates(segment: RecordingSegment): Promise<Uint8Array[]> {
  const raw = await downloadSegment(segment);
  if (!raw) {
    // eslint-disable-next-line no-console
    console.warn(`Failed to download segment ${segment.segment_index}`);
    return [];
  }

  try {
    // Direct reads ask Spaces for `Content-Encoding: identity` so the browser hands
    // over the stored gzip untouched, but sniff rather than assume: a layer that
    // inflated it already would otherwise fail the whole segment.
    const bytes = isGzip(raw) ? await decompressGzipBrowser(raw) : raw;
    return parseRawYjsUpdates(bytes);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn(`Failed to decode segment ${segment.segment_index}:`, err);
    return [];
  }
}

/**
 * Map over items with at most `limit` promises outstanding, preserving order.
 * Replay applies updates in segment order, so results are indexed, not raced.
 */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;

  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      results[index] = await fn(items[index]);
    }
  });

  await Promise.all(workers);
  return results;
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

    // Download and decode the whole range first, a few segments at a time. Each
    // segment used to be fetched, inflated and applied before the next one was even
    // requested, so a 50-segment scrub paid 50 round trips end to end.
    const perSegmentUpdates = await mapWithConcurrency(
      relevantSegments,
      FETCH_CONCURRENCY,
      fetchSegmentUpdates,
    );

    // Then apply in segment order — the downloads race, the replay does not.
    relevantSegments.forEach((seg, i) => {
      for (const update of perSegmentUpdates[i]) {
        try {
          Y.applyUpdate(doc, update);
        } catch (applyErr) {
          // eslint-disable-next-line no-console
          console.warn(`Failed to apply Yjs update in segment ${seg.segment_index}:`, applyErr);
        }
      }
    });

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
