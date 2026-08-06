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
  segmentIndex: (roomId: string) => `recording:${roomId}:segment_index`,
  active: (roomId: string) => `recording:${roomId}:active`,
};

const ACTIVE_TTL_SECONDS = 3600; // 1 hour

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

  // Push to Redis list (LPUSH for O(1) prepend)
  await redis.lpush(KEYS.buffer(roomId), record);

  // Refresh active TTL
  await redis.expire(KEYS.active(roomId), ACTIVE_TTL_SECONDS);
}

/**
 * Flush the Redis buffer to a segment file in DigitalOcean Spaces.
 * Called periodically and on room close.
 */
export async function flushRecordingBuffer(roomId: string): Promise<void> {
  const state = recordingStates.get(roomId);
  if (!state) return;

  const bufferKey = KEYS.buffer(roomId);

  // Get all buffered updates
  const records = await redis.lrange(bufferKey, 0, -1);
  if (records.length === 0) {
    logger.debug('Recording flush: buffer empty', { roomId });
    return;
  }

  // Clear buffer
  await redis.del(bufferKey);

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

  if (updates.length === 0) return;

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

  // Upload to Spaces
  const { key, size } = await uploadRecordingSegment(state.roomId, state.segmentIndex, segmentData);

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
): Promise<Array<{
  segment_index: number;
  start_timestamp: string;
  end_timestamp: string;
  spaces_object_key: string;
  update_count: number;
  compressed_size_bytes: number;
}>> {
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
  const { data, error } = await supabase
    .from('recording_segments')
    .select('segment_index, start_timestamp, end_timestamp, update_count')
    .eq('room_id', roomId)
    .order('segment_index', { ascending: true });

  if (error || !data || data.length === 0) {
    return {
      totalSegments: 0,
      totalUpdates: 0,
      durationMs: 0,
      startedAt: null,
      endedAt: null,
    };
  }

  const totalUpdates = data.reduce((sum, s) => sum + s.update_count, 0);
  const startedAt = data[0].start_timestamp;
  const endedAt = data[data.length - 1].end_timestamp;
  const durationMs = new Date(endedAt).getTime() - new Date(startedAt).getTime();

  return {
    totalSegments: data.length,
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

import { S3Client } from '@aws-sdk/client-s3';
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