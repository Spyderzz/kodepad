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

    setRemoteUsers(users);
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
