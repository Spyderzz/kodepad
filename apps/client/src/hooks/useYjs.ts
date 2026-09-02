/**
 * useYjs — React hook for Yjs document synchronization.
 *
 * Connects to a room's Yjs document via WebSocket, sets up
 * y-indexeddb persistence, and manages awareness state.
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

  const docRef = useRef<Y.Doc | null>(null);
  const providerRef = useRef<WebsocketProvider | null>(null);
  const indexeddbRef = useRef<IndexeddbPersistence | null>(null);
  const stateRef = useRef({ doc: null as Y.Doc | null, provider: null as WebsocketProvider | null });

  useEffect(() => {
    if (!nanoid || !isLoaded) return;

    let cancelled = false;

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
      const wsUrl = `${protocol}//${host}${port ? `:${port}` : ''}/ws/room/${nanoid}`;

      // Create Yjs document
      const doc = new Y.Doc();
      docRef.current = doc;
      stateRef.current.doc = doc;

      // Build URL params
      const params: Record<string, string> = {};
      if (token) {
        params.token = token;
      } else {
        params.anonymous = 'true';
      }

      // Create WebSocket provider
      const provider = new WebsocketProvider(wsUrl, nanoid, doc, {
        connect: true,
        params,
      });
      providerRef.current = provider;
      stateRef.current.provider = provider;

      // Set awareness user info
      const awareness = provider.awareness;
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
      const indexeddb = new IndexeddbPersistence(`kodepad-${nanoid}`, doc);
      indexeddbRef.current = indexeddb;

      // Connection status
      provider.on('status', (event: { status: string }) => {
        if (!cancelled) setIsConnected(event.status === 'connected');
      });

      // Sync status
      provider.on('sync', (synced: boolean) => {
        if (!cancelled) setIsSynced(synced);
      });
    }

    setup();

    // Cleanup
    return () => {
      cancelled = true;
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
      stateRef.current = { doc: null, provider: null };
    };
  }, [nanoid, isSignedIn, user?.id, user?.fullName, user?.username, user?.imageUrl, isLoaded]);

  const ytext = docRef.current?.getText('code') ?? null;

  return {
    doc: docRef.current,
    provider: providerRef.current,
    ytext,
    awareness: providerRef.current?.awareness ?? null,
    isConnected,
    isSynced,
  };
}
