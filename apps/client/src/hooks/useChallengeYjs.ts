/**
 * useChallengeYjs — React hook for connecting to a per-candidate challenge Y.Doc.
 *
 * The challenge WS endpoint is `/ws/challenge/:roomNanoid?candidate={candidateDbUserId}`.
 * If `candidateDbUserId` is omitted, the hook connects to the current user's own doc.
 * If `candidateDbUserId` is provided, it connects to that candidate's doc (interviewer mode).
 */
import { useState, useEffect, useCallback } from 'react';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import { useAuth } from '@clerk/clerk-react';
import { getSessionToken } from '../services/api';

interface UseChallengeYjsOptions {
  roomNanoid: string;
  candidateDbUserId?: string; // If provided, connect to that candidate's doc (interviewer mode)
}

interface UseChallengeYjsReturn {
  doc: Y.Doc | null;
  provider: WebsocketProvider | null;
  isConnected: boolean;
  isSynced: boolean;
}

export function useChallengeYjs({ roomNanoid, candidateDbUserId }: UseChallengeYjsOptions): UseChallengeYjsReturn {
  const { isSignedIn, isLoaded } = useAuth();
  const [doc, setDoc] = useState<Y.Doc | null>(null);
  const [provider, setProvider] = useState<WebsocketProvider | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [isSynced, setIsSynced] = useState(false);

  const getToken = useCallback(async (): Promise<string | null> => {
    try {
      return await getSessionToken();
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    if (!roomNanoid || !isLoaded) return;

    const yDoc = new Y.Doc();
    setDoc(yDoc);

    let disposed = false;
    let wsProvider: WebsocketProvider | null = null;

    // Build WS URL with optional candidate param.
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = window.location.hostname;
    const port = import.meta.env.DEV ? '3001' : (window.location.port ? window.location.port : '');
    const defaultWsBase = `${protocol}//${host}${port ? `:${port}` : ''}`;
    const wsBase = (import.meta.env.VITE_WS_URL || defaultWsBase).replace(/\/$/, '');
    const base = `${wsBase}/ws/challenge/${roomNanoid}`;

    const connect = async () => {
      let token: string | null = null;
      if (isSignedIn) {
        token = await getToken();
      }

      const params: Record<string, string> = {};
      if (token) params.token = token;
      if (candidateDbUserId) params.candidate = candidateDbUserId;
      const qs = new URLSearchParams(params).toString();
      const wsUrl = qs ? `${base}?${qs}` : base;

      if (disposed) return;

      wsProvider = new WebsocketProvider(wsUrl, roomNanoid, yDoc, {
        params,
        maxBackoffTime: 10000,
      });

      setProvider(wsProvider);

      wsProvider.on('status', (event: { status: string }) => {
        const connected = event.status === 'connected';
        setIsConnected(connected);
        if (!connected) setIsSynced(false);
      });

      wsProvider.on('sync', (synced: boolean) => {
        setIsSynced(synced);
      });
    };

    connect();

    return () => {
      disposed = true;
      if (wsProvider) wsProvider.destroy();
      setProvider(null);
      setIsConnected(false);
      setIsSynced(false);
    };
  }, [roomNanoid, candidateDbUserId, isLoaded, isSignedIn, getToken]);

  return { doc, provider, isConnected, isSynced };
}