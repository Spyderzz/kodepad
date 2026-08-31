/**
 * useAwareness — React hook for Yjs awareness state.
 *
 * Tracks remote users' cursor positions, selections, names, and colors
 * from the Yjs awareness protocol.
 */
import { useEffect, useState, useCallback } from 'react';
import type { WebsocketProvider } from 'y-websocket';
import type { AwarenessUser, AwarenessState } from '@kodepad/shared';

export interface RemoteUser extends AwarenessUser {
  id: number; // Yjs awareness client ID
  cursor?: { anchor: { line: number; ch: number }; head: { line: number; ch: number } } | null;
  selection?: { anchor: { line: number; ch: number }; head: { line: number; ch: number } } | null;
}

interface UseAwarenessReturn {
  remoteUsers: RemoteUser[];
  localClientId: number;
}

/** Position equality for a cursor or selection endpoint pair. */
function samePlacement(
  a: RemoteUser['cursor'] | undefined,
  b: RemoteUser['cursor'] | undefined,
): boolean {
  if (!a || !b) return !a === !b;
  return (
    a.anchor.line === b.anchor.line &&
    a.anchor.ch === b.anchor.ch &&
    a.head.line === b.head.line &&
    a.head.ch === b.head.ch
  );
}

/** Whether two remote-user lists are indistinguishable to a renderer. */
function sameUsers(a: RemoteUser[], b: RemoteUser[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((user, i) => {
    const other = b[i];
    return (
      user.id === other.id &&
      user.name === other.name &&
      user.color === other.color &&
      samePlacement(user.cursor, other.cursor) &&
      samePlacement(user.selection, other.selection)
    );
  });
}

export function useAwareness(
  awareness: WebsocketProvider['awareness'] | null | undefined,
): UseAwarenessReturn {
  const [remoteUsers, setRemoteUsers] = useState<RemoteUser[]>([]);
  const [localClientId, setLocalClientId] = useState<number>(0);

  const updateUsers = useCallback(() => {
    if (!awareness) {
      setRemoteUsers([]);
      return;
    }

    setLocalClientId(awareness.clientID);

    const states = awareness.getStates();
    const users: RemoteUser[] = [];

    states.forEach((state, clientId) => {
      // Skip local user
      if (clientId === awareness.clientID) return;

      const rawState = state as Record<string, unknown> | undefined;
      const user = rawState?.user as AwarenessUser | undefined;
      if (!user) return;

      // Extract cursor/selection from Yjs awareness cursor field
      // Yjs awareness format: { cursor: { anchor: {x,y}, head: {x,y} } }
      const cursorState = (rawState?.cursor as
        | { anchor: { line: number; ch: number }; head: { line: number; ch: number } }
        | null
        | undefined) ?? null;

      users.push({
        id: clientId,
        ...user,
        cursor: cursorState,
      });
    });

    // Awareness fires on every local cursor move too, so a solo session used to
    // re-render the whole page on each keystroke with an identical list. Publish a
    // new array only when something a consumer can see has actually changed.
    setRemoteUsers((prev) => (sameUsers(prev, users) ? prev : users));
  }, [awareness]);

  useEffect(() => {
    if (!awareness) {
      setRemoteUsers([]);
      return;
    }

    // Subscribe to awareness changes
    awareness.on('change', updateUsers);

    // Initial population
    updateUsers();

    return () => {
      awareness.off('change', updateUsers);
    };
  }, [awareness, updateUsers]);

  return { remoteUsers, localClientId };
}
