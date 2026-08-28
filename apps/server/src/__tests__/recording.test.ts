/**
 * Recording buffer drain tests.
 *
 * The flush path must not lose updates: not to a concurrent write landing
 * between the read and the clear, and not to an upload that fails after the
 * buffer has already been emptied.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { redisState, mockRedis, mockSupabase, mockUpload } = vi.hoisted(() => {
  const state: {
    lists: Map<string, string[]>;
    /** Pushed into the buffer the moment the drain script runs, mid-flush. */
    concurrentPush: string | null;
  } = { lists: new Map(), concurrentPush: null };

  const list = (key: string) => state.lists.get(key) ?? [];

  return {
    redisState: state,
    mockUpload: vi.fn(),
    mockSupabase: { from: vi.fn() },
    mockRedis: {
      incr: vi.fn(() => Promise.resolve(1)),
      setex: vi.fn(() => Promise.resolve('OK')),
      get: vi.fn(() => Promise.resolve('1')),
      llen: vi.fn((key: string) => Promise.resolve(list(key).length)),
      del: vi.fn((key: string) => {
        state.lists.delete(key);
        return Promise.resolve(1);
      }),
      expire: vi.fn(() => Promise.resolve(1)),
      multi: vi.fn(() => {
        const queued: Array<() => void> = [];
        const chain = {
          lpush: (key: string, value: string) => {
            queued.push(() => state.lists.set(key, [value, ...list(key)]));
            return chain;
          },
          expire: () => chain,
          exec: () => {
            queued.forEach((run) => run());
            return Promise.resolve([]);
          },
        };
        return chain;
      }),
      // Mirrors the Lua drain: move buffer onto staging, clear buffer, return staging.
      eval: vi.fn((_script: string, _numKeys: number, bufferKey: string, flushingKey: string) => {
        const pending = list(bufferKey);
        if (pending.length > 0) {
          state.lists.delete(bufferKey);
          state.lists.set(flushingKey, [...list(flushingKey), ...pending]);
        }
        // A keystroke arriving while the flush is in progress.
        if (state.concurrentPush) {
          state.lists.set(bufferKey, [state.concurrentPush]);
          state.concurrentPush = null;
        }
        return Promise.resolve(list(flushingKey));
      }),
    },
  };
});

vi.mock('../services/redis.js', () => ({ redis: mockRedis }));
vi.mock('../services/supabase.js', () => ({ supabase: mockSupabase }));
vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: class {},
  GetObjectCommand: class {
    constructor(public input: unknown) {}
  },
}));
vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: vi.fn(async () => 'https://spaces.test/signed'),
}));
vi.mock('@aws-sdk/lib-storage', () => ({
  Upload: class {
    done() {
      return mockUpload();
    }
  },
}));

const ROOM_ID = 'room-1';
const BUFFER = `recording:${ROOM_ID}:buffer`;
const FLUSHING = `recording:${ROOM_ID}:flushing`;

function record(timestamp: number, byte: number): string {
  return JSON.stringify({
    update: Buffer.from([byte]).toString('base64'),
    timestamp,
    origin: null,
  });
}

/** Update bytes, in order, of the segment blob handed to the uploader. */
function uploadedBytes(body: Buffer): number[] {
  const out: number[] = [];
  let offset = 0;
  while (offset < body.length) {
    const len = body.readUInt32BE(offset);
    offset += 4;
    out.push(...body.subarray(offset, offset + len));
    offset += len;
  }
  return out;
}

let lastUploadBody: Buffer | null = null;

async function loadService() {
  const mod = await import('../services/recording.js');
  return mod;
}

describe('flushRecordingBuffer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    redisState.lists = new Map();
    redisState.concurrentPush = null;
    lastUploadBody = null;

    mockSupabase.from.mockReturnValue({
      upsert: vi.fn(() => Promise.resolve({ data: null, error: null })),
    });
    mockUpload.mockImplementation(() => Promise.resolve({}));
  });

  it('uploads the buffered updates and clears the staging list', async () => {
    const { initRecording, flushRecordingBuffer } = await loadService();
    await initRecording(ROOM_ID, 'nano1');
    redisState.lists.set(BUFFER, [record(2, 0xbb), record(1, 0xaa)]);

    await flushRecordingBuffer(ROOM_ID);

    expect(mockUpload).toHaveBeenCalledTimes(1);
    expect(redisState.lists.has(FLUSHING)).toBe(false);
    expect(redisState.lists.has(BUFFER)).toBe(false);
  });

  it('never reads then separately deletes the buffer', async () => {
    const { initRecording, flushRecordingBuffer } = await loadService();
    await initRecording(ROOM_ID, 'nano1');
    redisState.lists.set(BUFFER, [record(1, 0xaa)]);

    await flushRecordingBuffer(ROOM_ID);

    expect(mockRedis.eval).toHaveBeenCalledTimes(1);
    // The buffer key itself is never handed to DEL; only the staging key is.
    for (const call of mockRedis.del.mock.calls) {
      expect(call[0]).not.toBe(BUFFER);
    }
  });

  it('keeps an update written while the flush is claiming the buffer', async () => {
    const { initRecording, flushRecordingBuffer } = await loadService();
    await initRecording(ROOM_ID, 'nano1');
    redisState.lists.set(BUFFER, [record(1, 0xaa)]);
    redisState.concurrentPush = record(2, 0xbb);

    await flushRecordingBuffer(ROOM_ID);

    // The late update stayed in the buffer rather than being deleted unread.
    expect(redisState.lists.get(BUFFER)).toEqual([record(2, 0xbb)]);
  });

  it('retries the same batch when the upload fails', async () => {
    const { initRecording, flushRecordingBuffer } = await loadService();
    await initRecording(ROOM_ID, 'nano1');
    redisState.lists.set(BUFFER, [record(1, 0xaa)]);
    mockUpload.mockRejectedValueOnce(new Error('spaces unavailable'));

    await expect(flushRecordingBuffer(ROOM_ID)).rejects.toThrow('spaces unavailable');

    // The batch survived the failure, staged for the next attempt.
    expect(redisState.lists.get(FLUSHING)).toEqual([record(1, 0xaa)]);

    mockUpload.mockImplementation((...args: unknown[]) => {
      void args;
      return Promise.resolve({});
    });
    await flushRecordingBuffer(ROOM_ID);

    expect(redisState.lists.has(FLUSHING)).toBe(false);
  });

  it('merges a stranded batch with newer updates on the retry', async () => {
    const { initRecording, flushRecordingBuffer } = await loadService();
    await initRecording(ROOM_ID, 'nano1');
    redisState.lists.set(FLUSHING, [record(1, 0xaa)]);
    redisState.lists.set(BUFFER, [record(2, 0xbb)]);

    await flushRecordingBuffer(ROOM_ID);

    expect(lastUploadBody).not.toBeNull();
    expect(uploadedBytes(lastUploadBody as Buffer)).toEqual([0xaa, 0xbb]);
  });

  it('does nothing when there is nothing buffered', async () => {
    const { initRecording, flushRecordingBuffer } = await loadService();
    await initRecording(ROOM_ID, 'nano1');

    await flushRecordingBuffer(ROOM_ID);

    expect(mockUpload).not.toHaveBeenCalled();
  });

  it('discards a batch that is entirely unparseable instead of retrying forever', async () => {
    const { initRecording, flushRecordingBuffer } = await loadService();
    await initRecording(ROOM_ID, 'nano1');
    redisState.lists.set(BUFFER, ['not json']);

    await flushRecordingBuffer(ROOM_ID);

    expect(mockUpload).not.toHaveBeenCalled();
    expect(redisState.lists.has(FLUSHING)).toBe(false);
  });
});

describe('recordUpdate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    redisState.lists = new Map();
    redisState.concurrentPush = null;
  });

  it('appends and refreshes the active marker in a single round trip', async () => {
    const { initRecording, recordUpdate } = await loadService();
    await initRecording(ROOM_ID, 'nano1');

    await recordUpdate(ROOM_ID, new Uint8Array([1, 2, 3]), null);

    expect(mockRedis.multi).toHaveBeenCalledTimes(1);
    expect(mockRedis.expire).not.toHaveBeenCalled();
    expect(redisState.lists.get(BUFFER)).toHaveLength(1);
  });
});

// Capture the segment blob the uploader is handed. The service builds it with
// `Readable.from([Buffer])`, which is the only place the assembled bytes are
// observable from outside.
vi.mock('node:stream', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:stream')>();
  const from = actual.Readable.from.bind(actual.Readable);
  return {
    ...actual,
    Readable: Object.assign(Object.create(actual.Readable), {
      from: (input: Iterable<Buffer> | Buffer) => {
        const chunks = Buffer.isBuffer(input) ? [input] : [...input];
        lastUploadBody = Buffer.concat(chunks);
        return from(chunks);
      },
    }),
  };
});
