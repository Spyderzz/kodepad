/**
 * useYjs — React hook for Yjs document synchronization.
 *
 * Connects to a room's Yjs document via WebSocket, sets up
 * y-indexeddb persistence, and manages awareness state.
 *
 * Returns a reactive doc/provider so consumers always see the latest instance
 * after the effect completes. Profile fields (name, avatar) are updated via
 * awareness.setLocalStateField rather than by tearing down the WS connection.
 */
import { useEffect, useRef, useState } from 'react';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import { IndexeddbPersistence } from 'y-indexeddb';
import { useAuth, useUser } from '@clerk/clerk-react';
import { getUserColor } from '../lib/colors';
import { getSessionToken } from '../services/api';
import type { AwarenessUser } from '@kodepad/shared';

interface UseYjsOptions {
  nanoid: string;
}

interface UseYjsReturn {
  doc: Y.Doc | null;
  provider: WebsocketProvider | null;
  ytext: Y.Text | null;
  awareness: WebsocketProvider['awareness'] | null;
  isConnected: boolean;
  isSynced: boolean;
}

export function useYjs({ nanoid }: UseYjsOptions): UseYjsReturn {
  const { isSignedIn, isLoaded } = useAuth();
  const { user } = useUser();
  const [isConnected, setIsConnected] = useState(false);
  const [isSynced, setIsSynced] = useState(false);
  const [doc, setDoc] = useState<Y.Doc | null>(null);
  const [provider, setProvider] = useState<WebsocketProvider | null>(null);

  const docRef = useRef<Y.Doc | null>(null);
  const providerRef = useRef<WebsocketProvider | null>(null);
  const indexeddbRef = useRef<IndexeddbPersistence | null>(null);
  const cancelledRef = useRef(false);

  useEffect(() => {
    if (!nanoid || !isLoaded) return;

    let cancelled = false;
    cancelledRef.current = false;

    async function setup() {
      if (cancelled) return;

      // Get auth token if signed in
      let token: string | null = null;
      if (isSignedIn) {
        token = await getSessionToken();
      }

      if (cancelled) return;

      // Build WebSocket URL
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const host = window.location.hostname;
      const port = import.meta.env.DEV ? '3001' : (window.location.port ? window.location.port : '');
      const defaultWsBase = `${protocol}//${host}${port ? `:${port}` : ''}`;
      const wsBase = (import.meta.env.VITE_WS_URL || defaultWsBase).replace(/\/$/, '');
      const wsUrl = `${wsBase}/ws/room/${nanoid}`;

      // Create Yjs document
      const yDoc = new Y.Doc();
      docRef.current = yDoc;

      // Build URL params
      const params: Record<string, string> = {};
      if (token) {
        params.token = token;
      } else {
        params.anonymous = 'true';
      }

      // Create WebSocket provider
      const yProvider = new WebsocketProvider(wsUrl, nanoid, yDoc, {
        connect: true,
        params,
      });
      providerRef.current = yProvider;

      // Set awareness user info
      const awareness = yProvider.awareness;
      const userName = user?.fullName ?? user?.username ?? 'Anonymous';
      const userColor = getUserColor(user?.id ?? nanoid);

      const awarenessUser: AwarenessUser = {
        name: userName,
        color: userColor,
        avatar_url: user?.imageUrl ?? '',
        is_owner: false,
        is_spectator: false,
        user_id: user?.id ?? null,
      };
      awareness.setLocalStateField('user', awarenessUser);

      // Set up y-indexeddb persistence for browser caching
      const indexeddb = new IndexeddbPersistence(`kodepad-${nanoid}`, yDoc);
      indexeddbRef.current = indexeddb;

      // Connection status
      yProvider.on('status', (event: { status: string }) => {
        if (!cancelled) setIsConnected(event.status === 'connected');
      });

      // Sync status
      yProvider.on('sync', (synced: boolean) => {
        if (!cancelled) setIsSynced(synced);
      });

      // Publish the doc/provider after everything is set up so consumers
      // always see a fully initialised instance.
      setDoc(yDoc);
      setProvider(yProvider);
    }

    setup();

    // Cleanup
    return () => {
      cancelled = true;
      cancelledRef.current = true;
      const p = providerRef.current;
      const i = indexeddbRef.current;
      const d = docRef.current;

      if (p) {
        p.awareness.setLocalState(null);
        p.disconnect();
      }
      if (i) i.destroy();
      if (d) d.destroy();

      providerRef.current = null;
      indexeddbRef.current = null;
      docRef.current = null;
      setDoc(null);
      setProvider(null);
    };
  // Only re-create the connection when the room or auth status changes. User
  // profile fields (name, avatar) are updated via awareness above and must not
  // tear down the WS connection, which would lose document state and cursors.
  }, [nanoid, isSignedIn, isLoaded]);

  // Update awareness when user profile fields change (without reconnecting).
  useEffect(() => {
    const p = providerRef.current;
    if (!p || !user) return;
    const awareness = p.awareness;
    const userName = user?.fullName ?? user?.username ?? 'Anonymous';
    const userColor = getUserColor(user?.id ?? nanoid);
    awareness.setLocalStateField('user', {
      name: userName,
      color: userColor,
      avatar_url: user?.imageUrl ?? '',
      is_owner: false,
      is_spectator: false,
      user_id: user?.id ?? null,
    } satisfies AwarenessUser);
  }, [user?.fullName, user?.username, user?.imageUrl, user?.id, nanoid]);

  const ytext = doc?.getText('code') ?? null;

  return {
    doc,
    provider,
    ytext,
    awareness: provider?.awareness ?? null,
    isConnected,
    isSynced,
  };
}
