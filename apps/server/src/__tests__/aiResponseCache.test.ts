/**
 * Gemini response cache tests.
 *
 * Explain, Fix and Test are read-only questions about a snippet, so a room full of
 * people asking the same question about the same function used to pay Gemini once
 * per person. These tests pin the cache that replaced that: the answer is keyed by
 * a SHA-256 of the whole prompt, a hit replays the same SSE frames without calling
 * Gemini and is billed as zero tokens, `implement` is never cached, and a Redis
 * outage costs money rather than correctness.
 */

// Read at config load time. `getClient()` refuses to build a client without it.
process.env.GEMINI_API_KEY = 'test-gemini-key';

import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockRedis, mockGenerate } = vi.hoisted(() => ({
  mockRedis: {
    get: vi.fn<(key: string) => Promise<string | null>>().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue('OK'),
  },
  mockGenerate: vi.fn(),
}));

vi.mock('../services/redis.js', () => ({ redis: mockRedis }));
vi.mock('../services/aiUsage.js', () => ({
  estimateTokens: (text: string) => Math.max(1, Math.round((text?.length ?? 0) / 4)),
}));
vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = { generateContentStream: mockGenerate };
  },
}));

/** SSE frames are separated by a blank line. */
const FRAME_SEP = '\n\n';

/** The TTL the cache is written with, in seconds. */
const DAY = 86_400;

/** The widest slice a replayed answer is allowed to emit. */
const REPLAY_CHUNK = 256;

/** A key for any cacheable feature: the feature name, then a SHA-256 hex digest. */
const AI_KEY = /^cache:ai:(explain|fix|test):[0-9a-f]{64}$/;

/** A Gemini stream: one chunk per string, usage riding on the last of them. */
function geminiStream(chunks: string[], totalTokenCount?: number) {
  return {
    async *[Symbol.asyncIterator]() {
      for (let i = 0; i < chunks.length; i += 1) {
        const last = i === chunks.length - 1;
        yield {
          text: chunks[i],
          usageMetadata: last && totalTokenCount ? { totalTokenCount } : undefined,
        };
      }
    },
  };
}

/** A response that records what was written to it. */
function fakeRes() {
  const writes: string[] = [];
  const state = { ended: false };
  return {
    writes,
    state,
    res: {
      write: (chunk: string) => {
        writes.push(chunk);
        return true;
      },
      end: () => {
        state.ended = true;
      },
    } as unknown as import('express').Response,
  };
}

/** The decoded payload of every frame written, in order. */
function frames(writes: string[]): Array<Record<string, unknown>> {
  return writes
    .join('')
    .split(FRAME_SEP)
    .filter((f) => f.startsWith('data: '))
    .map((f) => JSON.parse(f.slice('data: '.length)) as Record<string, unknown>);
}

/** The text a client reading those frames would end up with. */
function replayed(writes: string[]): string {
  return frames(writes)
    .map((f) => (typeof f.token === 'string' ? f.token : ''))
    .join('');
}

const CODE = 'function add(a, b) { return a + b; }';

async function gemini() {
  return import('../services/gemini.js');
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  mockRedis.get.mockResolvedValue(null);
  mockRedis.set.mockResolvedValue('OK');
  mockGenerate.mockResolvedValue(geminiStream(['Adds ', 'two numbers.'], 40));
});

describe('gemini response cache — misses', () => {
  it('calls Gemini and writes the answer through under a hashed key', async () => {
    const { explainCode } = await gemini();
    const { res, writes } = fakeRes();

    const out = await explainCode({ code: CODE, language: 'js' }, res);

    expect(mockGenerate).toHaveBeenCalledTimes(1);
    expect(replayed(writes)).toBe('Adds two numbers.');
    expect(mockRedis.set).toHaveBeenCalledWith(
      expect.stringMatching(AI_KEY),
      'Adds two numbers.',
      'EX',
      DAY,
    );
    // Caching must not disturb the reported usage on a real call.
    expect(out.tokens).toBe(40);
  });

  it('looks the answer up before calling Gemini', async () => {
    const { explainCode } = await gemini();

    await explainCode({ code: CODE, language: 'js' }, fakeRes().res);

    const [readKey] = mockRedis.get.mock.calls[0];
    const [writeKey] = mockRedis.set.mock.calls[0];
    // Same prompt, same key: the next caller can find what this one paid for.
    expect(readKey).toBe(writeKey);
    expect(readKey).toMatch(/^cache:ai:explain:[0-9a-f]{64}$/);
  });

  it('does not cache a stream that failed part way through', async () => {
    const { explainCode } = await gemini();
    mockGenerate.mockRejectedValueOnce(new Error('upstream 503'));

    await expect(explainCode({ code: CODE, language: 'js' }, fakeRes().res)).rejects.toThrow(
      'upstream 503',
    );

    // A truncated answer stored now would be served as the real one all day.
    expect(mockRedis.set).not.toHaveBeenCalled();
  });

  it('caches nothing when Gemini returns an empty answer', async () => {
    const { explainCode } = await gemini();
    mockGenerate.mockResolvedValueOnce(geminiStream([''], 5));

    await explainCode({ code: CODE, language: 'js' }, fakeRes().res);

    expect(mockRedis.set).not.toHaveBeenCalled();
  });
});

describe('gemini response cache — hits', () => {
  it('answers from Redis without calling Gemini, at zero tokens', async () => {
    const { explainCode } = await gemini();
    mockRedis.get.mockResolvedValue('A cached explanation.');
    const { res, writes, state } = fakeRes();

    const out = await explainCode({ code: CODE, language: 'js' }, res);

    expect(mockGenerate).not.toHaveBeenCalled();
    expect(mockRedis.set).not.toHaveBeenCalled();
    expect(out).toEqual({ text: 'A cached explanation.', tokens: 0 });
    expect(replayed(writes)).toBe('A cached explanation.');
    expect(state.ended).toBe(true);
  });

  it('replays the same frame sequence a live stream produces', async () => {
    const { generateTests } = await gemini();
    const cached = 'x'.repeat(REPLAY_CHUNK * 2 + 7);
    mockRedis.get.mockResolvedValue(cached);
    const { res, writes } = fakeRes();

    await generateTests({ code: CODE, language: 'js' }, res);

    const decoded = frames(writes);
    // Token frames, then exactly one terminator — what the client's reader expects.
    expect(decoded[decoded.length - 1]).toEqual({ done: true });
    expect(decoded.filter((f) => f.done === true)).toHaveLength(1);
    // Sliced rather than sent as one enormous line.
    expect(decoded).toHaveLength(4);
    for (const frame of decoded.slice(0, -1)) {
      expect(frame.done).toBe(false);
      expect(String(frame.token).length).toBeLessThanOrEqual(REPLAY_CHUNK);
    }
    expect(replayed(writes)).toBe(cached);
  });
});

describe('gemini response cache — keyspace', () => {
  it('keys each feature under its own prefix', async () => {
    const { explainCode, suggestFix, generateTests } = await gemini();

    await explainCode({ code: CODE, language: 'js' }, fakeRes().res);
    await suggestFix({ code: CODE, language: 'js', errorMessage: 'boom' }, fakeRes().res);
    await generateTests({ code: CODE, language: 'js' }, fakeRes().res);

    const prefixes = mockRedis.get.mock.calls.map(([k]) => String(k).split(':')[2]);
    expect(prefixes).toEqual(['explain', 'fix', 'test']);
    for (const [key] of mockRedis.get.mock.calls) expect(key).toMatch(AI_KEY);
  });

  it('separates the same code asked two different questions', async () => {
    const { explainCode, generateTests } = await gemini();

    await explainCode({ code: CODE, language: 'js' }, fakeRes().res);
    await generateTests({ code: CODE, language: 'js' }, fakeRes().res);

    const [explainKey, testKey] = mockRedis.get.mock.calls.map(([k]) => String(k));
    // The hash covers the system prompt, so an explanation is never served as tests
    // and editing a system prompt retires the answers written under the old one.
    expect(explainKey.split(':')[3]).not.toBe(testKey.split(':')[3]);
  });

  it('separates different code, and reuses one key for identical input', async () => {
    const { explainCode } = await gemini();

    await explainCode({ code: CODE, language: 'js' }, fakeRes().res);
    await explainCode({ code: 'const x = 1;', language: 'js' }, fakeRes().res);
    await explainCode({ code: CODE, language: 'js' }, fakeRes().res);

    const keys = mockRedis.get.mock.calls.map(([k]) => String(k));
    expect(keys[0]).not.toBe(keys[1]);
    expect(keys[2]).toBe(keys[0]);
  });

  it('never caches an implement answer', async () => {
    const { generateFromComment } = await gemini();

    await generateFromComment(
      { comment: 'add two numbers', code: CODE, language: 'js' },
      fakeRes().res,
    );

    // Implement writes into the caller's buffer; a day-old answer there is a wrong
    // answer, so the prompt is not looked up and the result is not stored.
    expect(mockGenerate).toHaveBeenCalledTimes(1);
    expect(mockRedis.get).not.toHaveBeenCalled();
    expect(mockRedis.set).not.toHaveBeenCalled();
  });

  it('skips the cache for the guard paths that never reach Gemini', async () => {
    const { explainCode } = await gemini();
    const { res, writes } = fakeRes();

    const out = await explainCode({ code: '   ', language: 'js' }, res);

    expect(out).toEqual({ text: '', tokens: 0 });
    expect(mockRedis.get).not.toHaveBeenCalled();
    expect(mockRedis.set).not.toHaveBeenCalled();
    expect(frames(writes).at(-1)).toEqual({ done: true });
  });
});

describe('gemini response cache — Redis outages', () => {
  it('falls through to Gemini when the lookup fails', async () => {
    const { explainCode } = await gemini();
    mockRedis.get.mockRejectedValue(new Error('connection refused'));
    const { res, writes } = fakeRes();

    const out = await explainCode({ code: CODE, language: 'js' }, res);

    // A cache that is down costs money, not correctness.
    expect(mockGenerate).toHaveBeenCalledTimes(1);
    expect(replayed(writes)).toBe('Adds two numbers.');
    expect(out.tokens).toBe(40);
  });

  it('still answers when the write-through fails', async () => {
    const { generateTests } = await gemini();
    mockRedis.set.mockRejectedValue(new Error('OOM command not allowed'));
    const { res, writes, state } = fakeRes();

    const out = await generateTests({ code: CODE, language: 'js' }, res);

    expect(out.text).toBe('Adds two numbers.');
    expect(state.ended).toBe(true);
    expect(frames(writes).at(-1)).toEqual({ done: true });
  });
});
