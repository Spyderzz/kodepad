/**
 * Shadow doc persistence tests.
 *
 * Writes are debounced, so the tests that matter are about what the debounce
 * must not cost: a reader must never see a stale document, and a shadow doc that
 * has been merged and deleted must not come back.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Y } from '../lib/yjs.js';

const { redisStore, ops, mockRedis, mockSupabase, mockGetRoomState } = vi.hoisted(() => {
  const store = new Map<string, string>();
  const opLog: string[] = [];
  return {
    redisStore: store,
    ops: opLog,
    mockGetRoomState: vi.fn(),
    mockSupabase: { from: vi.fn() },
    mockRedis: {
      get: vi.fn((key: string) => Promise.resolve(store.get(key) ?? null)),
      set: vi.fn((key: string, value: string) => {
        opLog.push('set');
        store.set(key, value);
        return Promise.resolve('OK');
      }),
      del: vi.fn((key: string) => {
        opLog.push('del');
        store.delete(key);
        return Promise.resolve(1);
      }),
      ttl: vi.fn((key: string) => Promise.resolve(store.has(key) ? 1800 : -2)),
    },
  };
});

vi.mock('../services/redis.js', () => ({ redis: mockRedis }));
vi.mock('../services/supabase.js', () => ({ supabase: mockSupabase }));
vi.mock('../ws/roomState.js', () => ({ getRoomState: mockGetRoomState }));
vi.mock('../services/collegeCommunity.js', () => ({ recordActivity: vi.fn() }));

const ROOM = 'test-room';
const REQUEST = 'req1';
const KEY = `shadow:${ROOM}:${REQUEST}`;

/** Seed Redis with a shadow doc holding `text`, as `approveRequest` would. */
function seedShadow(text: string): void {
  const doc = new Y.Doc();
  doc.getText('code').insert(0, text);
  redisStore.set(KEY, Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64'));
}

/** The `code` text of the document currently stored in Redis. */
function storedText(): string {
  const raw = redisStore.get(KEY);
  if (!raw) return '';
  const doc = new Y.Doc();
  Y.applyUpdate(doc, new Uint8Array(Buffer.from(raw, 'base64')));
  return doc.getText('code').toString();
}

async function openShadow(): Promise<Y.Doc> {
  const { getOrCreateShadowDoc } = await import('../services/contributions.js');
  const doc = await getOrCreateShadowDoc(ROOM, REQUEST);
  if (!doc) throw new Error('shadow doc missing');
  return doc;
}

/** Resolve a Supabase table read to each result in turn. */
function chain(results: Array<unknown>) {
  let index = 0;
  return vi.fn(() => {
    const next = () => Promise.resolve(results[index++] ?? { data: null, error: null });
    const c: Record<string, unknown> = {};
    for (const method of ['select', 'insert', 'update', 'eq', 'in', 'order', 'limit']) {
      c[method] = vi.fn(() => c);
    }
    c.single = vi.fn(next);
    c.maybeSingle = vi.fn(next);
    return c;
  });
}

describe('shadow doc persistence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    redisStore.clear();
    ops.length = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('collapses a burst of keystrokes into one write', async () => {
    seedShadow('');
    const doc = await openShadow();
    ops.length = 0;

    for (const ch of 'hello') {
      doc.getText('code').insert(doc.getText('code').length, ch);
    }

    // Nothing written yet — the timer has not fired.
    expect(mockRedis.set).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(2_000);

    expect(mockRedis.set).toHaveBeenCalledTimes(1);
    // The state is encoded when the timer fires, so the single write carries the
    // whole burst rather than the first keystroke.
    expect(storedText()).toBe('hello');
  });

  it('does not write again while the contributor keeps typing', async () => {
    seedShadow('');
    const doc = await openShadow();

    doc.getText('code').insert(0, 'a');
    await vi.advanceTimersByTimeAsync(1_500);
    doc.getText('code').insert(1, 'b');
    await vi.advanceTimersByTimeAsync(1_500);

    expect(mockRedis.set).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(2_000);
    expect(mockRedis.set).toHaveBeenCalledTimes(1);
    expect(storedText()).toBe('ab');
  });

  it('flushes the pending edit before the diff is read', async () => {
    seedShadow('const x = 1;');
    const doc = await openShadow();
    mockGetRoomState.mockReturnValue({ info: { id: 'r1' }, yDoc: new Y.Doc() });

    doc.getText('code').insert(doc.getText('code').length, ' // fixed');
    // No timer advance: the edit is still behind the debounce.

    const { getDiff } = await import('../services/contributions.js');
    const diff = await getDiff(REQUEST, ROOM);

    const shadow = new Y.Doc();
    Y.applyUpdate(shadow, new Uint8Array(Buffer.from(diff?.shadow_state_base64 ?? '', 'base64')));
    expect(shadow.getText('code').toString()).toBe('const x = 1; // fixed');
  });

  it('flushes every pending edit on shutdown', async () => {
    seedShadow('');
    const doc = await openShadow();

    doc.getText('code').insert(0, 'unsaved');

    const { flushAllShadowDocs } = await import('../services/contributions.js');
    await flushAllShadowDocs();

    expect(storedText()).toBe('unsaved');
  });

  it('does not recreate the shadow key after the merge deletes it', async () => {
    seedShadow('const x = 1;');
    const doc = await openShadow();

    const mainDoc = new Y.Doc();
    mockGetRoomState.mockReturnValue({ info: { id: 'r1' }, yDoc: mainDoc });
    mockSupabase.from = chain([
      { data: { id: REQUEST, room_id: 'r1', requester_id: 'u1', status: 'approved' }, error: null },
      { data: { id: REQUEST, room_id: 'r1', requester_id: 'u1', status: 'merged' }, error: null },
    ]);

    // The contributor is still typing as the owner merges.
    doc.getText('code').insert(doc.getText('code').length, ' // late');

    const { mergeRequest } = await import('../services/contributions.js');
    await mergeRequest(REQUEST, ROOM);

    expect(ops[ops.length - 1]).toBe('del');
    expect(redisStore.has(KEY)).toBe(false);

    // A stale timer must not put the key back with a fresh 30-minute TTL.
    await vi.advanceTimersByTimeAsync(5_000);
    expect(redisStore.has(KEY)).toBe(false);
    expect(ops[ops.length - 1]).toBe('del');
  });
});
