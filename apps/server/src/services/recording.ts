/**
 * Recording Service — Yjs Update Capture & DigitalOcean Spaces Upload
 *
 * Captures all Yjs document updates per room, buffers them in Redis,
 * periodically flushes compressed segments to DigitalOcean Spaces,
 * and maintains an index in Supabase for timeline queries.
 */
import { config } from '../lib/config.js';
import { supabase } from './supabase.js';
import { redis } from './redis.js';
import { logger } from '../lib/logger.js';
import type { YjsUpdateOrigin } from '@kodepad/shared';

// ─── Types ────────────────────────────────────────────────────────

export interface RecordingUpdate {
  update: Uint8Array;
  timestamp: number;      // server timestamp (ms since epoch)
  origin: YjsUpdateOrigin;            // Yjs tracked origin (for undo scoping)
}

export interface RecordingSegment {
  segmentIndex: number;
  startTimestamp: number;
  endTimestamp: number;
  spacesKey: string;
  updateCount: number;
  compressedSize: number;
}

/** A `recording_segments` row as playback reads it. */
export interface RecordingSegmentRow {
  segment_index: number;
  start_timestamp: string;
  end_timestamp: string;
  spaces_object_key: string;
  update_count: number;
  compressed_size_bytes: number;
}

/**
 * A segment plus the short-lived URL the browser fetches it from directly.
 * `download_url` is null when signing failed, in which case the client falls
 * back to the `/api/v1/spaces/*` proxy for that segment.
 */
export interface PlaybackSegment extends RecordingSegmentRow {
  download_url: string | null;
  url_expires_at: string | null;
}

export interface RecordingMeta {
  totalSegments: number;
  totalUpdates: number;
  durationMs: number;
  startedAt: string | null;
  endedAt: string | null;
}

// ─── Redis Key Helpers ────────────────────────────────────────────

const KEYS = {
  buffer: (roomId: string) => `recording:${roomId}:buffer`,
  // Staging list a flush drains into, so an in-flight upload cannot be clobbered
  // by concurrent writes and a failed upload does not lose its batch.
  flushing: (roomId: string) => `recording:${roomId}:flushing`,
  segmentIndex: (roomId: string) => `recording:${roomId}:segment_index`,
  active: (roomId: string) => `recording:${roomId}:active`,
};

const ACTIVE_TTL_SECONDS = 3600; // 1 hour

/**
 * Atomically claim the pending buffer for a flush.
 *
 * Reading the buffer with LRANGE and then deleting it is two round trips: any
 * update recorded between them is deleted without ever being uploaded. This
 * moves every entry onto a staging list and clears the buffer inside one Redis
 * command, so a concurrent LPUSH either lands in the batch being claimed or
 * stays in the buffer for the next flush.
 *
 * Entries left in staging by an earlier failed upload are returned again, so a
 * failed flush retries its batch instead of dropping it. Order inside the list
 * does not matter: the caller sorts by the recorded timestamp.
 *
 * KEYS[1] = buffer list, KEYS[2] = staging list. Returns the staging contents.
 */
const CLAIM_BUFFER_SCRIPT = `
local pending = redis.call('LRANGE', KEYS[1], 0, -1)
if #pending > 0 then
  redis.call('DEL', KEYS[1])
  for i = 1, #pending do
    redis.call('RPUSH', KEYS[2], pending[i])
  end
end
return redis.call('LRANGE', KEYS[2], 0, -1)
`;

// ─── Recording State ──────────────────────────────────────────────

interface RecordingState {
  roomId: string;
  roomNanoid: string;
  segmentIndex: number;
  flushInterval: ReturnType<typeof setInterval> | null;
  currentSegmentStart: number | null;
}

const recordingStates = new Map<string, RecordingState>();

// ─── Core Functions ───────────────────────────────────────────────

/**
 * Initialize recording for a room. Called when Yjs doc is created.
 */
export async function initRecording(roomId: string, roomNanoid: string): Promise<void> {
  // Get next segment index from Redis
  const indexKey = KEYS.segmentIndex(roomId);
  const segmentIndex = await redis.incr(indexKey);

  // Mark as active
  await redis.setex(KEYS.active(roomId), ACTIVE_TTL_SECONDS, '1');

  // Store state
  recordingStates.set(roomId, {
    roomId,
    roomNanoid,
    segmentIndex,
    flushInterval: null,
    currentSegmentStart: Date.now(),
  });

  logger.info('Recording initialized', { roomId, roomNanoid, segmentIndex });
}

/**
 * Record a Yjs update. Pushes to Redis buffer with timestamp.
 */
export async function recordUpdate(roomId: string, update: Uint8Array, origin: YjsUpdateOrigin): Promise<void> {
  const state = recordingStates.get(roomId);
  if (!state) {
    // Recording not initialized for this room (shouldn't happen)
    return;
  }

  const timestamp = Date.now();

  // Initialize segment start time on first update
  if (state.currentSegmentStart === null) {
    state.currentSegmentStart = timestamp;
  }

  // Serialize update to base64 for Redis storage
  const updateB64 = Buffer.from(update).toString('base64');
  const originB64 = origin ? Buffer.from(JSON.stringify(origin)).toString('base64') : null;

  const record = JSON.stringify({
    update: updateB64,
    timestamp,
    origin: originB64,
  });

  // Append and refresh the active marker in one round trip. Every keystroke
  // reaches this path, so a second sequential await doubles the Redis traffic
  // and the latency for no benefit.
  await redis
    .multi()
    .lpush(KEYS.buffer(roomId), record)
    .expire(KEYS.active(roomId), ACTIVE_TTL_SECONDS)
    .exec();
}

/**
 * Flush the Redis buffer to a segment file in DigitalOcean Spaces.
 * Called periodically and on room close.
 */
export async function flushRecordingBuffer(roomId: string): Promise<void> {
  const state = recordingStates.get(roomId);
  if (!state) return;

  const bufferKey = KEYS.buffer(roomId);
  const flushingKey = KEYS.flushing(roomId);

  // Claim the buffer atomically (see CLAIM_BUFFER_SCRIPT).
  const records = (await redis.eval(CLAIM_BUFFER_SCRIPT, 2, bufferKey, flushingKey)) as string[];
  if (!records || records.length === 0) {
    logger.debug('Recording flush: buffer empty', { roomId });
    return;
  }

  // Parse updates from Redis buffer
  const parsed = records.map((r) => {
    try {
      const parsed = JSON.parse(r);
      return {
        update: new Uint8Array(Buffer.from(parsed.update, 'base64')),
        timestamp: parsed.timestamp as number,
        origin: parsed.origin ? JSON.parse(Buffer.from(parsed.origin, 'base64').toString()) : null,
      } as RecordingUpdate;
    } catch (err) {
      logger.warn('Failed to parse recording update', { error: (err as Error).message });
      return null;
    }
  });

  const updates = parsed.filter((u): u is RecordingUpdate => u !== null);

  if (updates.length === 0) {
    // Every claimed record was unparseable, so retrying cannot help. Drop the
    // staged batch rather than re-reading it on every subsequent flush.
    await redis.del(flushingKey);
    return;
  }

  // Sort by timestamp (using force-cast to handle Buffer→Uint8Array)
  updates.sort((a, b) => (a?.timestamp ?? 0) - (b?.timestamp ?? 0));

  const startTimestamp = state.currentSegmentStart ?? updates[0].timestamp;
  const endTimestamp = updates[updates.length - 1].timestamp;

  // Serialize raw updates as binary blob:
  // Format: [4-byte update_len][update_bytes][4-byte update_len][update_bytes]...
  const buffers: Buffer[] = [];
  for (const u of updates) {
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(u.update.length);
    buffers.push(lenBuf, Buffer.from(u.update));
  }
  const segmentData = Buffer.concat(buffers);

  // Upload to Spaces. A throw here leaves the batch in the staging list and the
  // segment index unchanged, so the next flush retries the same segment.
  const { key, size } = await uploadRecordingSegment(state.roomId, state.segmentIndex, segmentData);

  // The bytes are durable in Spaces now, so the staged copy can go. Re-uploading
  // them would only overwrite the same object key.
  await redis.del(flushingKey);

  // Persist segment index to Supabase
  const { error } = await supabase.from('recording_segments').upsert({
    room_id: state.roomId,
    segment_index: state.segmentIndex,
    start_timestamp: new Date(startTimestamp).toISOString(),
    end_timestamp: new Date(endTimestamp).toISOString(),
    spaces_object_key: key,
    update_count: updates.length,
    compressed_size_bytes: size,
    created_at: new Date().toISOString(),
  });

  if (error) {
    logger.error('Failed to persist recording segment index', { error: error.message, roomId });
  }

  logger.info('Recording segment flushed', {
    roomId,
    segmentIndex: state.segmentIndex,
    updateCount: updates.length,
    compressedSize: size,
    spacesKey: key,
  });

  // Increment segment index for next flush
  state.segmentIndex++;
  state.currentSegmentStart = null;
}

/**
 * Get recording segments for a room, optionally filtered by time range.
 */
export async function getSegments(
  roomId: string,
  fromTs?: number,
  toTs?: number,
  limit: number = 100,
  offset: number = 0
): Promise<RecordingSegmentRow[]> {
  let query = supabase
    .from('recording_segments')
    .select('segment_index, start_timestamp, end_timestamp, spaces_object_key, update_count, compressed_size_bytes')
    .eq('room_id', roomId)
    .order('segment_index', { ascending: true })
    .range(offset, offset + limit - 1);

  if (fromTs) {
    query = query.gte('end_timestamp', new Date(fromTs).toISOString());
  }
  if (toTs) {
    query = query.lte('start_timestamp', new Date(toTs).toISOString());
  }

  const { data, error } = await query;

  if (error) {
    logger.error('Failed to fetch recording segments', { error: error.message, roomId });
    return [];
  }

  return data ?? [];
}

/**
 * Get recording metadata (aggregate stats).
 */
export async function getRecordingMeta(roomId: string): Promise<RecordingMeta> {
  const [firstRes, lastRes, countRes] = await Promise.all([
    supabase
      .from('recording_segments')
      .select('start_timestamp')
      .eq('room_id', roomId)
      .order('segment_index', { ascending: true })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('recording_segments')
      .select('end_timestamp')
      .eq('room_id', roomId)
      .order('segment_index', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('recording_segments')
      .select('update_count', { count: 'exact' })
      .eq('room_id', roomId),
  ]);

  if (!firstRes.data || !lastRes.data || !countRes.data || countRes.data.length === 0) {
    return {
      totalSegments: 0,
      totalUpdates: 0,
      durationMs: 0,
      startedAt: null,
      endedAt: null,
    };
  }

  const totalUpdates = countRes.data.reduce((sum, s: { update_count: number }) => sum + (s.update_count ?? 0), 0);
  const startedAt = firstRes.data.start_timestamp;
  const endedAt = lastRes.data.end_timestamp;
  const durationMs = new Date(endedAt).getTime() - new Date(startedAt).getTime();

  return {
    totalSegments: countRes.count ?? countRes.data.length,
    totalUpdates,
    durationMs,
    startedAt,
    endedAt,
  };
}

/**
 * Finalize recording on room close. Flushes buffer and cleans up state.
 */
export async function finalizeRecording(roomId: string): Promise<void> {
  // Final flush
  await flushRecordingBuffer(roomId);

  // A non-empty staging list here means the last upload failed and nothing else
  // will retry it, since the room is closing. Keep it visible in the log and
  // give it a TTL so a permanently failing room cannot leak a list forever.
  const stranded = await redis.llen(KEYS.flushing(roomId));
  if (stranded > 0) {
    logger.warn('Recording finalized with unflushed updates', { roomId, stranded });
    await redis.expire(KEYS.flushing(roomId), ACTIVE_TTL_SECONDS);
  }

  // Remove active marker
  await redis.del(KEYS.active(roomId));

  // Clear interval if running
  const state = recordingStates.get(roomId);
  if (state?.flushInterval) {
    clearInterval(state.flushInterval);
  }

  recordingStates.delete(roomId);

  logger.info('Recording finalized', { roomId });
}

/**
 * Check if a room has an active recording.
 */
export async function isRecordingActive(roomId: string): Promise<boolean> {
  const result = await redis.get(KEYS.active(roomId));
  return result === '1';
}

// ─── Spaces Upload ────────────────────────────────────────────────

import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Upload } from '@aws-sdk/lib-storage';
import { createGzip } from 'node:zlib';
import { Readable } from 'node:stream';

const s3 = new S3Client({
  region: config.spaces.region,
  endpoint: `https://${config.spaces.region}.digitaloceanspaces.com`,
  credentials: {
    accessKeyId: config.spaces.access_key,
    secretAccessKey: config.spaces.secret_key,
  },
});

async function uploadRecordingSegment(
  roomId: string,
  segmentIndex: number,
  data: Uint8Array
): Promise<{ key: string; size: number }> {
  const key = `recordings/${roomId}/segment_${segmentIndex.toString().padStart(4, '0')}.yjs.gz`;

  // Stream gzip-compressed upload — avoids buffering the whole segment in
  // memory and keeps the event loop free during the transfer.
  const source = Readable.from([Buffer.from(data)]);
  const gzip = createGzip();

  const upload = new Upload({
    client: s3,
    params: {
      Bucket: config.spaces.bucket,
      Key: key,
      Body: source.pipe(gzip),
      ContentType: 'application/gzip',
      ContentEncoding: 'gzip',
    },
  });

  // Manually track compressed size (Upload doesn't expose it directly)
  let compressedSize = 0;
  gzip.on('data', (chunk: Buffer) => { compressedSize += chunk.length; });

  await upload.done();

  return { key, size: compressedSize };
}

// ─── Playback URLs ─────────────────────────────────────────

/**
 * How long a playback URL stays valid — long enough to scrub a whole session
 * without re-fetching the segment list, short enough that a copied URL stops
 * working before it is worth sharing.
 */
const PLAYBACK_URL_TTL_SECONDS = 900;

/**
 * The window a public room's playback URLs are aligned to.
 *
 * A presigned URL normally carries the exact instant it was signed, so two viewers
 * of the same recording are handed two different URLs for the same bytes. A CDN keys
 * its cache on the whole URL, query string included, which makes every request a
 * miss and every miss an origin GET — putting an edge in front of Spaces would have
 * changed nothing. Rounding the signing time down to a fixed window makes the URL a
 * pure function of (key, window), so every viewer inside the window asks the edge for
 * the same object and only the first one reaches Spaces.
 *
 * Set to the same 15 minutes a per-request URL was valid for, so the minimum usable
 * life of a URL does not change; only its maximum does, to twice the window, because
 * a URL minted at the end of a window still has to be good for a full scrub.
 */
const PLAYBACK_CACHE_WINDOW_SECONDS = PLAYBACK_URL_TTL_SECONDS;
const CACHEABLE_URL_TTL_SECONDS = PLAYBACK_CACHE_WINDOW_SECONDS * 2;

/** Warn once per process rather than once per segment of every timeline. */
let warnedAboutCdnUrl = false;

/**
 * The configured CDN base, or null when there is none to use.
 *
 * A misconfigured value is not fatal: playback falls back to the Spaces origin, and
 * the client falls back again to the `/api/v1/spaces/*` proxy, so the worst case is
 * the cost profile this change set out to improve, not a broken timeline.
 */
function resolveCdnBase(): URL | null {
  const raw = config.spaces.cdn_url;
  if (!raw) return null;

  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error(`unsupported protocol ${parsed.protocol}`);
    }
    return parsed;
  } catch (err) {
    if (!warnedAboutCdnUrl) {
      warnedAboutCdnUrl = true;
      logger.warn('SPACES_CDN_URL is not a usable URL — serving public playback from the Spaces origin', {
        error: (err as Error).message,
        value: raw,
      });
    }
    return null;
  }
}

/**
 * Point a signed Spaces URL at the CDN edge, keeping its path and signature.
 *
 * The signature covers the origin host, so this only works in front of an edge that
 * forwards to the Space with the origin's own Host header — which is what a Spaces
 * CDN endpoint, or a pull zone whose origin is the bucket, does. The query string
 * has to survive too, or the object arrives unsigned and Spaces refuses it.
 */
function toEdgeUrl(signedUrl: string, base: URL): string {
  try {
    const origin = new URL(signedUrl);
    const prefix = base.pathname === '/' ? '' : base.pathname.replace(/[/]+$/, '');
    return `${base.origin}${prefix}${origin.pathname}${origin.search}`;
  } catch {
    // An unparseable signed URL is the signer's problem, not the edge's.
    return signedUrl;
  }
}

/** Per-call playback URL policy. */
export interface PlaybackUrlOptions {
  /**
   * True when these segments are already readable by anyone who asks for the room —
   * a public room. Only then may a URL be shared between viewers and held at an edge.
   */
  cacheable?: boolean;
}

/**
 * Attach a direct, short-lived download URL to each segment.
 *
 * Playback used to pull every segment through `GET /api/v1/spaces/*`, so one scrub
 * across 50 segments streamed 50 objects through this process — each re-running the
 * access check, holding a socket for the whole transfer, and serialising behind the
 * proxy's rate limit. Signing is a local HMAC over the request, so the browser can
 * fetch the objects straight from Spaces, concurrently, and the server moves none of
 * the bytes.
 *
 * Authorization does not move off the request, it moves up it: the caller is cleared
 * for the room before this is reached, and the URLs handed back cover only that
 * room's own segments, only for the next fifteen minutes.
 *
 * `ResponseContentEncoding: 'identity'` stops Spaces from advertising the stored
 * `Content-Encoding: gzip`, which would have `fetch()` transparently inflate the body
 * — playback parses the compressed bytes itself. The client sniffs the gzip magic
 * number anyway, so a layer that ignores the override cannot break replay.
 *
 * A signing failure downgrades that one segment to `download_url: null` instead of
 * failing the whole timeline; the client falls back to the proxy for those.
 *
 * Segments of a public room are signed for a window rather than an instant and,
 * where a CDN is configured, addressed at the edge. Everything a private room's
 * viewer receives is unchanged: a URL nobody else holds, valid for fifteen minutes,
 * pointing at the origin, and marked `no-store` so no shared cache keeps it.
 */
export async function attachPlaybackUrls(
  segments: RecordingSegmentRow[],
  options: PlaybackUrlOptions = {},
): Promise<PlaybackSegment[]> {
  if (segments.length === 0) return [];

  const cacheable = options.cacheable === true;
  const edge = cacheable ? resolveCdnBase() : null;

  // Aligning to the window start rather than `now` is the whole mechanism: it is
  // what makes two viewers' URLs identical. `expiresIn` is measured from the signing
  // date, so it has to cover the window as well as a viewer's own scrub.
  const windowMs = PLAYBACK_CACHE_WINDOW_SECONDS * 1000;
  const signingDate = cacheable ? new Date(Math.floor(Date.now() / windowMs) * windowMs) : null;
  const ttlSeconds = cacheable ? CACHEABLE_URL_TTL_SECONDS : PLAYBACK_URL_TTL_SECONDS;

  const expiresAt = new Date(
    (signingDate?.getTime() ?? Date.now()) + ttlSeconds * 1000,
  ).toISOString();

  // The response headers are part of what gets signed, so cache policy travels with
  // the URL and cannot be stripped in transit. A public segment may be held for the
  // length of one window: a URL is only ever handed out during its own window, so a
  // copy cached on first fetch expires no later than the URL that fetched it.
  const cacheControl = cacheable
    ? `public, max-age=${PLAYBACK_CACHE_WINDOW_SECONDS}`
    : 'private, no-store, max-age=0';

  return Promise.all(
    segments.map(async (segment) => {
      try {
        const signed = await getSignedUrl(
          s3,
          new GetObjectCommand({
            Bucket: config.spaces.bucket,
            Key: segment.spaces_object_key,
            ResponseContentEncoding: 'identity',
            ResponseCacheControl: cacheControl,
          }),
          signingDate ? { expiresIn: ttlSeconds, signingDate } : { expiresIn: ttlSeconds },
        );
        const url = edge ? toEdgeUrl(signed, edge) : signed;
        return { ...segment, download_url: url, url_expires_at: expiresAt };
      } catch (err) {
        logger.warn('Failed to sign recording segment URL', {
          error: (err as Error).message,
          key: segment.spaces_object_key,
        });
        return { ...segment, download_url: null, url_expires_at: null };
      }
    }),
  );
}