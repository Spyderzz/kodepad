/**
 * useAwareness identity tests.
 *
 * Awareness emits `change` for the local client too, and y-monaco writes the
 * local cursor on every selection move — so the hook fired once per keystroke.
 * It published a freshly built array each time, re-rendering every consumer of
 * the room page even in a session with no one else in it. These tests pin the
 * list's referential identity, which is what decides whether React re-renders.
 */
import { describe, it, expect } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAwareness } from '../hooks/useAwareness';

type Handler = () => void;

/** The slice of the awareness protocol the hook actually touches. */
class FakeAwareness {
  clientID = 1;
  states = new Map<number, unknown>();
  private handlers = new Set<Handler>();

  getStates() {
    return this.states;
  }

  on(_event: string, fn: Handler) {
    this.handlers.add(fn);
  }

  off(_event: string, fn: Handler) {
    this.handlers.delete(fn);
  }

  /** What the protocol does after any client, local included, changes state. */
  emitChange() {
    this.handlers.forEach((fn) => fn());
  }
}

function place(line: number, ch: number) {
  return { anchor: { line, ch }, head: { line, ch } };
}

function peer(id: number, cursor: ReturnType<typeof place> | null) {
  return [id, { user: { name: `user-${id}`, color: '#ff0000' }, cursor }] as const;
}

function mount(awareness: FakeAwareness) {
  return renderHook(() =>
    useAwareness(awareness as unknown as Parameters<typeof useAwareness>[0]),
  );
}

describe('useAwareness', () => {
  it('keeps the same list when a change touches nothing remote', () => {
    const awareness = new FakeAwareness();
    const [id, state] = peer(2, place(1, 4));
    awareness.states.set(id, state);

    const { result } = mount(awareness);
    const first = result.current.remoteUsers;

    // A local keystroke: the local cursor moved, no remote state did.
    act(() => awareness.emitChange());
    act(() => awareness.emitChange());

    expect(result.current.remoteUsers).toBe(first);
  });

  it('publishes a new list when a remote cursor moves', () => {
    const awareness = new FakeAwareness();
    awareness.states.set(...peer(2, place(1, 4)));

    const { result } = mount(awareness);
    const first = result.current.remoteUsers;

    act(() => {
      awareness.states.set(...peer(2, place(9, 1)));
      awareness.emitChange();
    });

    expect(result.current.remoteUsers).not.toBe(first);
    expect(result.current.remoteUsers[0].cursor).toEqual(place(9, 1));
  });

  it('publishes a new list when someone joins or leaves', () => {
    const awareness = new FakeAwareness();
    awareness.states.set(...peer(2, null));

    const { result } = mount(awareness);
    expect(result.current.remoteUsers).toHaveLength(1);

    act(() => {
      awareness.states.set(...peer(3, null));
      awareness.emitChange();
    });
    expect(result.current.remoteUsers).toHaveLength(2);

    const two = result.current.remoteUsers;
    act(() => {
      awareness.states.delete(3);
      awareness.emitChange();
    });
    expect(result.current.remoteUsers).not.toBe(two);
    expect(result.current.remoteUsers).toHaveLength(1);
  });

  it('never reports the local client as remote', () => {
    const awareness = new FakeAwareness();
    awareness.states.set(...peer(1, place(0, 0)));
    awareness.states.set(...peer(2, place(0, 0)));

    const { result } = mount(awareness);

    expect(result.current.localClientId).toBe(1);
    expect(result.current.remoteUsers.map((u) => u.id)).toEqual([2]);
  });
});
