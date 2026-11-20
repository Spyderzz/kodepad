/**
 * Spectator delay buffer tests.
 *
 * The buffer was only ever compacted once 1,000 entries had been applied, and
 * pruning is the only thing that frees an update after the delayed doc has caught
 * up to it -- so a room editing at a modest pace never reached the threshold and
 * held every update it had ever received in server RAM for as long as it stayed
 * open. The 100ms tick also ran for the whole life of every room, edited or not.
 *
 * These pin both: retention is bounded by count and by age, and the timer exists
 * only while the delayed doc is actually behind.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Y } from '../lib/yjs.js';

// The logger schedules a write of its own, which would show up in the timer counts
// these tests read to decide whether the delay is still ticking.
vi.mock('../lib/logger.js', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { SpectatorDelay } from '../ws/spectatorDelay.js';

/** The shortest delay the constructor allows, so the tests can stay small. */
const DELAY = 5_000;

/** How often the delayed doc advances while the buffer has work in it. */
const TICK = 100;

/** Entries the buffer may hold before a tick compacts it. */
const PRUNE_AFTER_APPLIED = 50;

/**
 * How full the buffer is, reached into directly: retention is the property under
 * test and nothing public reports it.
 */
function buffered(delay: SpectatorDelay): number {
  return (delay as unknown as { buffer: unknown[] }).buffer.length;
}

/** A source doc whose updates can be fed through a delay in order. */
function source() {
  const doc = new Y.Doc();
  const updates: Uint8Array[] = [];
  doc.on('update', (u: Uint8Array) => updates.push(u));
  return { doc, updates, text: doc.getText('code') };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('SpectatorDelay — the delay itself', () => {
  it('holds an update back for the full delay, then applies it', () => {
    const delayed = new Y.Doc();
    const delay = new SpectatorDelay(DELAY, delayed);
    const src = source();
    src.text.insert(0, 'hello');
    delay.addUpdate(src.updates[0]);

    vi.advanceTimersByTime(DELAY - TICK);
    expect(delayed.getText('code').toString()).toBe('');

    vi.advanceTimersByTime(TICK * 2);
    expect(delayed.getText('code').toString()).toBe('hello');

    delay.destroy();
  });

  it('keeps a spectator behind by the delay across several edits', () => {
    const delayed = new Y.Doc();
    const delay = new SpectatorDelay(DELAY, delayed);
    const src = source();

    src.text.insert(0, 'a');
    delay.addUpdate(src.updates[0]);
    vi.advanceTimersByTime(2_000);
    src.text.insert(1, 'b');
    delay.addUpdate(src.updates[1]);

    // The first edit is due, the second is not.
    vi.advanceTimersByTime(3_100);
    expect(delayed.getText('code').toString()).toBe('a');

    vi.advanceTimersByTime(2_000);
    expect(delayed.getText('code').toString()).toBe('ab');

    delay.destroy();
  });
});

describe('SpectatorDelay — what the buffer keeps', () => {
  it('does not grow without bound at a low edit rate', () => {
    const delay = new SpectatorDelay(DELAY, new Y.Doc());
    const src = source();

    // One edit every two seconds for ten minutes: 300 updates, nowhere near the
    // 1,000 applied entries the old threshold waited for.
    for (let i = 0; i < 300; i += 1) {
      src.text.insert(0, 'x');
      delay.addUpdate(src.updates[i]);
      vi.advanceTimersByTime(2_000);
    }

    // At this rate the age rule is what fires, long before 50 entries pile up:
    // what is left is the delay window plus the last few seconds of history.
    expect(buffered(delay)).toBeLessThan(20);

    delay.destroy();
  });

  it('compacts once enough entries have been applied', () => {
    const delay = new SpectatorDelay(DELAY, new Y.Doc());
    const src = source();

    // Fast enough that the count rule is what fires, not the age rule.
    for (let i = 0; i < 400; i += 1) {
      src.text.insert(0, 'y');
      delay.addUpdate(src.updates[i]);
      vi.advanceTimersByTime(100);
    }

    // The delay window holds ~50 updates at this rate, and compaction caps the
    // applied entries sitting behind them at about as many again.
    expect(buffered(delay)).toBeLessThanOrEqual(PRUNE_AFTER_APPLIED * 2 + 5);
    delay.destroy();
  });

  it('lets go of everything once the delayed doc has caught up', () => {
    const delayed = new Y.Doc();
    const delay = new SpectatorDelay(DELAY, delayed);
    const src = source();
    src.text.insert(0, 'done');
    delay.addUpdate(src.updates[0]);

    vi.advanceTimersByTime(DELAY + TICK);

    // The update has been applied, so keeping it is pure cost.
    expect(delayed.getText('code').toString()).toBe('done');
    expect(buffered(delay)).toBe(0);

    delay.destroy();
  });
});

describe('SpectatorDelay — when the timer runs', () => {
  it('starts no timer for a room nobody has edited', () => {
    const delay = new SpectatorDelay(DELAY, new Y.Doc());

    // Every open room used to hold a 100ms interval whether or not it had work.
    expect(vi.getTimerCount()).toBe(0);

    delay.destroy();
  });

  it('runs a timer only while the delayed doc is behind', () => {
    const delay = new SpectatorDelay(DELAY, new Y.Doc());
    const src = source();

    src.text.insert(0, 'a');
    delay.addUpdate(src.updates[0]);
    expect(vi.getTimerCount()).toBe(1);

    vi.advanceTimersByTime(DELAY + TICK);
    expect(vi.getTimerCount()).toBe(0);

    delay.destroy();
  });

  it('picks the timer back up on the next edit', () => {
    const delayed = new Y.Doc();
    const delay = new SpectatorDelay(DELAY, delayed);
    const src = source();

    src.text.insert(0, 'a');
    delay.addUpdate(src.updates[0]);
    vi.advanceTimersByTime(DELAY + TICK);
    expect(vi.getTimerCount()).toBe(0);

    src.text.insert(1, 'b');
    delay.addUpdate(src.updates[1]);
    expect(vi.getTimerCount()).toBe(1);

    vi.advanceTimersByTime(DELAY + TICK);
    expect(delayed.getText('code').toString()).toBe('ab');
    expect(vi.getTimerCount()).toBe(0);

    delay.destroy();
  });

  it('stays stopped after destroy, whatever arrives next', () => {
    const delay = new SpectatorDelay(DELAY, new Y.Doc());
    const src = source();
    src.text.insert(0, 'a');
    delay.addUpdate(src.updates[0]);

    delay.destroy();
    expect(vi.getTimerCount()).toBe(0);

    // A queued doc update landing after teardown must not revive the room.
    src.text.insert(1, 'b');
    delay.addUpdate(src.updates[1]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves a caller-owned delayed doc alive on destroy', () => {
    const delayed = new Y.Doc();
    const delay = new SpectatorDelay(DELAY, delayed);
    const src = source();
    src.text.insert(0, 'a');
    delay.addUpdate(src.updates[0]);
    vi.advanceTimersByTime(DELAY + TICK);

    delay.destroy();

    // The doc is registered in y-websocket's map and outlives this instance.
    expect(delayed.isDestroyed).not.toBe(true);
    expect(delayed.getText('code').toString()).toBe('a');
  });
});

describe('SpectatorDelay — progress reporting', () => {
  it('reports nothing outstanding when the buffer is empty', () => {
    const delay = new SpectatorDelay(DELAY, new Y.Doc());

    expect(delay.getDelayProgress()).toEqual({ totalDelayMs: DELAY, remainingMs: 0 });

    delay.destroy();
  });

  it('counts down the newest edit while it is still held back', () => {
    const delay = new SpectatorDelay(DELAY, new Y.Doc());
    const src = source();
    src.text.insert(0, 'a');
    delay.addUpdate(src.updates[0]);

    vi.advanceTimersByTime(2_000);
    expect(delay.getDelayProgress().remainingMs).toBe(DELAY - 2_000);

    delay.destroy();
  });
});
