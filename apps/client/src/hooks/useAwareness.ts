/**
 * useAwareness — React hook for Yjs awareness state.
 *
 * Tracks remote users' cursor positions, selections, names, and colors
 * from the Yjs awareness protocol.
 */
import { useEffect, useState, useCallback } from 'react';
import type * as Y from 'yjs';
import type { WebsocketProvider } from 'y-websocket';

export interface RemoteUser {
  id: number; // Yjs awareness client ID
  name: string;
  color: string;
  avatar_url: string;
  is_owner: boolean;
  is_spectator: boolean;
  user_id: string | null;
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

      const user = (state as Record<string, unknown>).user as Record<string, unknown> | undefined;
      if (!user) return;

      // Extract cursor/selection from Yjs awareness cursor field
      // Yjs awareness format: { cursor: { anchor: {x,y}, head: {x,y} } }
      const cursorState = (state as Record<string, unknown>).cursor as
        | { anchor: { line: number; ch: number }; head: { line: number; ch: number } }
        | null
        | undefined;

      users.push({
        id: clientId,
        name: (user.name as string) ?? `User ${clientId}`,
        color: (user.color as string) ?? '#7c3aed',
        avatar_url: (user.avatar_url as string) ?? '',
        is_owner: (user.is_owner as boolean) ?? false,
        is_spectator: (user.is_spectator as boolean) ?? false,
        user_id: (user.user_id as string) ?? null,
        cursor: cursorState ?? null,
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
