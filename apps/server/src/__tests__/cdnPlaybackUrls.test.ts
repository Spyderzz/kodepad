/**
 * Edge-cacheable playback URL tests.
 *
 * A presigned URL carries the instant it was signed, so two viewers of the same
 * public recording used to receive two different URLs for identical bytes — and a CDN
 * keys its cache on the whole URL, query string included, so every request would have
 * been a miss and an origin GET. These tests pin the replacement: a public room's
 * segments are signed against a shared window and addressed at the configured edge,
 * a private room's are not, and a broken CDN value degrades to the origin.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { testConfig } from './fixtures/config.js';

const { getSignedUrl, signCalls, warnings } = vi.hoisted(() => {
  const calls: Array<{ input: Record<string, unknown>; options: Record<string, unknown> }> = [];
  const logged: Array<{ message: string; meta?: unknown }> = [];
  return {
    signCalls: calls,
    warnings: logged,
    getSignedUrl: vi.fn(
      async (
        _client: unknown,
        command: { input: Record<string, unknown> },
        options: { expiresIn?: number; signingDate?: Date } = {},
      ) => {
        calls.push({ input: command.input, options });
        // Stand in for the real signature: whatever the signing date is has to show
        // up in the query string, because that is exactly what a cache keys on.
        const stamp = options.signingDate ? options.signingDate.toISOString() : String(Date.now());
        return (
          `https://nyc3.digitaloceanspaces.com/kodepad-recordings/${String(command.input.Key)}` +
          `?X-Amz-Date=${encodeURIComponent(stamp)}&X-Amz-Expires=${String(options.expiresIn)}` +
          '&X-Amz-Signature=deadbeef'
        );
      },
    ),
  };
});

// Outside `vi.hoisted`, which runs before the imports it would need. The `vi.mock`
// factory below is lazy — it runs when the mocked module is first imported, which is
// inside a test — so referencing this from there is safe.
const mockConfig = {
  ...testConfig,
  spaces: { ...testConfig.spaces, bucket: 'kodepad-recordings', cdn_url: '' },
};

vi.mock('../lib/config.js', () => ({ config: mockConfig }));
vi.mock('../lib/logger.js', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn((message: string, meta?: unknown) => {
      warnings.push({ message, meta });
    }),
  },
}));
vi.mock('../services/redis.js', () => ({ redis: { get: vi.fn(), del: vi.fn(), eval: vi.fn() } }));
vi.mock('../services/supabase.js', () => ({ supabase: { from: vi.fn() } }));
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

const WINDOW_MS = 900_000;

/** Fresh module graph, so the once-per-process CDN warning can be observed. */
async function loadRecording() {
  vi.resetModules();
  return import('../services/recording.js');
}

beforeEach(() => {
  signCalls.length = 0;
  warnings.length = 0;
  getSignedUrl.mockClear();
  mockConfig.spaces.cdn_url = '';
  vi.useFakeTimers();
  // Deliberately not on a window boundary: alignment has to be computed, not lucky.
  vi.setSystemTime(new Date('2026-08-28T12:07:31.412Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('attachPlaybackUrls — public rooms', () => {
  it('signs every viewer in a window the same URL', async () => {
    const { attachPlaybackUrls } = await loadRecording();

    const first = await attachPlaybackUrls([row(0)], { cacheable: true });
    vi.setSystemTime(new Date('2026-08-28T12:14:59.999Z')); // same window, 7 min later
    const second = await attachPlaybackUrls([row(0)], { cacheable: true });

    // Byte-identical, so the second viewer's request is an edge hit rather than an
    // origin GET. Before window alignment these differed on every call.
    expect(second[0].download_url).toBe(first[0].download_url);
    expect(second[0].url_expires_at).toBe(first[0].url_expires_at);
  });

  it('starts a new URL in the next window', async () => {
    const { attachPlaybackUrls } = await loadRecording();

    const first = await attachPlaybackUrls([row(0)], { cacheable: true });
    vi.setSystemTime(new Date('2026-08-28T12:15:00.000Z'));
    const next = await attachPlaybackUrls([row(0)], { cacheable: true });

    expect(next[0].download_url).not.toBe(first[0].download_url);
  });

  it('aligns the signing date to the window start', async () => {
    const { attachPlaybackUrls } = await loadRecording();

    await attachPlaybackUrls([row(0)], { cacheable: true });

    const signingDate = signCalls[0].options.signingDate as Date;
    expect(signingDate.getTime() % WINDOW_MS).toBe(0);
    expect(signingDate.getTime()).toBeLessThanOrEqual(Date.now());
    expect(Date.now() - signingDate.getTime()).toBeLessThan(WINDOW_MS);
  });

  it('covers a full scrub from the far end of the window', async () => {
    const { attachPlaybackUrls } = await loadRecording();

    const [segment] = await attachPlaybackUrls([row(0)], { cacheable: true });

    // A URL minted at the last second of its window still has to be good for the
    // fifteen minutes a private room's URL gets, so the lifetime is twice the window.
    expect(signCalls[0].options.expiresIn).toBe(1800);
    const remaining = new Date(segment.url_expires_at as string).getTime() - Date.now();
    expect(remaining).toBeGreaterThan(15 * 60 * 1000);
    expect(remaining).toBeLessThanOrEqual(30 * 60 * 1000);
  });

  it('signs a cache policy that cannot outlive the URL', async () => {
    const { attachPlaybackUrls } = await loadRecording();

    await attachPlaybackUrls([row(0)], { cacheable: true });

    // Signed, so it is part of the request an edge cannot alter, and capped at one
    // window while the URL itself lives for two.
    expect(signCalls[0].input.ResponseCacheControl).toBe('public, max-age=900');
    expect(signCalls[0].input.ResponseContentEncoding).toBe('identity');
  });
});

describe('attachPlaybackUrls — private rooms', () => {
  it('keeps the per-request URL it always had', async () => {
    const { attachPlaybackUrls } = await loadRecording();

    await attachPlaybackUrls([row(0)]);

    expect(signCalls[0].options).toEqual({ expiresIn: 900 });
    expect(signCalls[0].options.signingDate).toBeUndefined();
  });

  it('marks the response no-store', async () => {
    const { attachPlaybackUrls } = await loadRecording();

    await attachPlaybackUrls([row(0)], { cacheable: false });

    // A room only members can read must not leave a copy in a shared cache.
    expect(signCalls[0].input.ResponseCacheControl).toBe('private, no-store, max-age=0');
  });

  it('never routes a member-only segment through the edge', async () => {
    mockConfig.spaces.cdn_url = 'https://cdn.kodepad.test';
    const { attachPlaybackUrls } = await loadRecording();

    const [segment] = await attachPlaybackUrls([row(0)]);

    expect(segment.download_url).toContain('nyc3.digitaloceanspaces.com');
    expect(segment.download_url).not.toContain('cdn.kodepad.test');
  });
});

describe('attachPlaybackUrls — CDN host rewriting', () => {
  it('addresses a public segment at the edge, signature intact', async () => {
    mockConfig.spaces.cdn_url = 'https://cdn.kodepad.test';
    const { attachPlaybackUrls } = await loadRecording();

    const [segment] = await attachPlaybackUrls([row(0)], { cacheable: true });

    const url = new URL(segment.download_url as string);
    expect(url.host).toBe('cdn.kodepad.test');
    expect(url.pathname).toBe(`/kodepad-recordings/${row(0).spaces_object_key}`);
    // Drop the query and Spaces rejects the object; the signature lives there.
    expect(url.searchParams.get('X-Amz-Signature')).toBe('deadbeef');
    expect(url.searchParams.get('X-Amz-Expires')).toBe('1800');
  });

  it('keeps a base path on the CDN endpoint', async () => {
    mockConfig.spaces.cdn_url = 'https://edge.kodepad.test/spaces';
    const { attachPlaybackUrls } = await loadRecording();

    const [segment] = await attachPlaybackUrls([row(0)], { cacheable: true });

    expect(new URL(segment.download_url as string).pathname).toBe(
      `/spaces/kodepad-recordings/${row(0).spaces_object_key}`,
    );
  });

  it('serves from the origin when the CDN value is unusable', async () => {
    mockConfig.spaces.cdn_url = 'cdn.kodepad.test';
    const { attachPlaybackUrls } = await loadRecording();

    const out = await attachPlaybackUrls([row(0), row(1)], { cacheable: true });

    // Degrade to the cost profile this change improved on, not to a broken timeline.
    expect(out[0].download_url).toContain('nyc3.digitaloceanspaces.com');
    expect(out[1].download_url).toContain('nyc3.digitaloceanspaces.com');
    // One warning for the config, not one per segment of every timeline.
    expect(warnings.filter((w) => w.message.includes('SPACES_CDN_URL'))).toHaveLength(1);
  });

  it('still window-aligns with no CDN configured', async () => {
    const { attachPlaybackUrls } = await loadRecording();

    const first = await attachPlaybackUrls([row(0)], { cacheable: true });
    vi.setSystemTime(new Date('2026-08-28T12:09:00.000Z'));
    const second = await attachPlaybackUrls([row(0)], { cacheable: true });

    // The browser cache and any reverse proxy already in front of Spaces benefit
    // from a stable URL; the CDN is a host swap on top, not the mechanism.
    expect(second[0].download_url).toBe(first[0].download_url);
  });

  it('drops one unsignable public segment to the proxy', async () => {
    mockConfig.spaces.cdn_url = 'https://cdn.kodepad.test';
    const { attachPlaybackUrls } = await loadRecording();
    getSignedUrl.mockRejectedValueOnce(new Error('credentials unavailable'));

    const out = await attachPlaybackUrls([row(0), row(1)], { cacheable: true });

    expect(out[0].download_url).toBeNull();
    expect(out[0].url_expires_at).toBeNull();
    expect(out[1].download_url).toContain('cdn.kodepad.test');
  });
});
