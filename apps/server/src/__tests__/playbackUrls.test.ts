/**
 * Playback URL signing tests.
 *
 * Playback used to stream every segment back through the server's Spaces proxy.
 * These tests pin the replacement: the segment list carries one short-lived signed
 * URL per segment, the object is requested with the stored gzip left alone, and a
 * segment that cannot be signed degrades to the proxy rather than failing the
 * timeline.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { signCalls, getSignedUrl, mockRedis, mockSupabase } = vi.hoisted(() => {
  const calls: Array<Record<string, unknown>> = [];
  return {
    signCalls: calls,
    getSignedUrl: vi.fn(
      async (
        _client: unknown,
        command: { input: Record<string, unknown> },
        _options?: { expiresIn?: number },
      ) => {
        calls.push(command.input);
        return `https://spaces.test/${String(command.input.Key)}?signed`;
      },
    ),
    mockRedis: { get: vi.fn(), del: vi.fn(), eval: vi.fn() },
    mockSupabase: { from: vi.fn() },
  };
});

vi.mock('../services/redis.js', () => ({ redis: mockRedis }));
vi.mock('../services/supabase.js', () => ({ supabase: mockSupabase }));
vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: class {},
  GetObjectCommand: class {
    constructor(public input: Record<string, unknown>) {}
  },
}));
vi.mock('@aws-sdk/lib-storage', () => ({ Upload: class {} }));
vi.mock('@aws-sdk/s3-request-presigner', () => ({ getSignedUrl }));

type Row = Awaited<ReturnType<typeof import('../services/recording.js').getSegments>>[number];

/** A segment row as `getSegments` returns it. */
function row(index: number): Row {
  return {
    segment_index: index,
    start_timestamp: new Date(1_000 * index).toISOString(),
    end_timestamp: new Date(1_000 * index + 999).toISOString(),
    spaces_object_key: `recordings/room-1/segment_${String(index).padStart(4, '0')}.yjs.gz`,
    update_count: 3,
    compressed_size_bytes: 128,
  };
}

beforeEach(() => {
  signCalls.length = 0;
  getSignedUrl.mockClear();
});

describe('attachPlaybackUrls', () => {
  it('signs one URL per segment and keeps the row intact', async () => {
    const { attachPlaybackUrls } = await import('../services/recording.js');
    const rows = [row(0), row(1), row(2)];

    const out = await attachPlaybackUrls(rows);

    expect(getSignedUrl).toHaveBeenCalledTimes(3);
    expect(out.map((s) => s.download_url)).toEqual(
      rows.map((r) => `https://spaces.test/${r.spaces_object_key}?signed`),
    );
    // The metadata playback scrubs on has to survive the round trip untouched.
    expect(out[1]).toMatchObject(rows[1]);
  });

  it('asks Spaces to leave the stored gzip encoded', async () => {
    const { attachPlaybackUrls } = await import('../services/recording.js');

    await attachPlaybackUrls([row(0)]);

    // Without this the browser would transparently inflate the body and the
    // segment parser would be handed something it cannot read.
    expect(signCalls[0]).toMatchObject({
      Key: row(0).spaces_object_key,
      ResponseContentEncoding: 'identity',
    });
  });

  it('expires the URLs fifteen minutes out', async () => {
    const { attachPlaybackUrls } = await import('../services/recording.js');
    const before = Date.now();

    const [segment] = await attachPlaybackUrls([row(0)]);

    const expiry = new Date(segment.url_expires_at as string).getTime();
    expect(expiry - before).toBeGreaterThan(14 * 60 * 1000);
    expect(expiry - before).toBeLessThanOrEqual(15 * 60 * 1000 + 1_000);
    expect(getSignedUrl.mock.calls[0][2]).toEqual({ expiresIn: 900 });
  });

  it('drops one unsignable segment to the proxy instead of failing the timeline', async () => {
    const { attachPlaybackUrls } = await import('../services/recording.js');
    getSignedUrl.mockRejectedValueOnce(new Error('credentials unavailable'));

    const out = await attachPlaybackUrls([row(0), row(1)]);

    expect(out[0].download_url).toBeNull();
    expect(out[0].url_expires_at).toBeNull();
    // Still a segment the client can replay — just via `/api/v1/spaces/*`.
    expect(out[0].spaces_object_key).toBe(row(0).spaces_object_key);
    expect(out[1].download_url).toContain('signed');
  });

  it('signs nothing for an empty timeline', async () => {
    const { attachPlaybackUrls } = await import('../services/recording.js');

    expect(await attachPlaybackUrls([])).toEqual([]);
    expect(getSignedUrl).not.toHaveBeenCalled();
  });
});
