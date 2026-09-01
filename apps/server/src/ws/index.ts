/**
 * WebSocket connection handler for Kodepad.
 * Routes connections based on path to the appropriate handler.
 */
import type { IncomingMessage } from 'node:http';
import type { WebSocket } from 'ws';
import { logger } from '../lib/logger.js';
import { handleYjsConnection, validateRoomAccess } from './yjsHandler.js';
import { handleShadowConnection } from './shadowHandler.js';
import { handleChallengeConnection } from './challengeHandler.js';
import { handleChatEvent, registerChatClient, unregisterChatClient } from './chatHandler.js';

/**
 * Handle an incoming WebSocket upgrade.
 * Routes to Yjs handler for /ws/room/:nanoid and chat handler for /ws/chat/:nanoid.
 */
export async function handleWsConnection(ws: WebSocket, req: IncomingMessage): Promise<void> {
  const url = req.url ?? '';

  // Route: /ws/shadow/:roomNanoid/:requestId — Shadow doc editing
  const shadowMatch = url.match(/^\/ws\/shadow\/([a-zA-Z0-9_-]+)\/([a-zA-Z0-9_-]+)/);
  if (shadowMatch) {
    const roomNanoid = shadowMatch[1];
    const requestId = shadowMatch[2];
    const params = new URLSearchParams(url.includes('?') ? url.split('?')[1] : '');
    const token = params.get('token') ?? undefined;

    logger.debug('Shadow WS connection', { room: roomNanoid, request_id: requestId, hasToken: !!token });
    handleShadowConnection(ws, req, roomNanoid, requestId, token);
    return;
  }

  // Route: /ws/room/:nanoid — Yjs CRDT sync
  const roomMatch = url.match(/^\/ws\/room\/([a-zA-Z0-9_-]+)/);
  if (roomMatch) {
    const roomNanoid = roomMatch[1];
    const params = new URLSearchParams(url.includes('?') ? url.split('?')[1] : '');
    const token = params.get('token') ?? undefined;
    const anonymous = params.get('anonymous') === 'true';

    logger.debug('Yjs WS connection', { room: roomNanoid, hasToken: !!token, anonymous });
    handleYjsConnection(ws, req, roomNanoid, token, anonymous);
    return;
  }

  // Route: /ws/challenge/:nanoid — Challenge mode Yjs
  const challengeMatch = url.match(/^\/ws\/challenge\/([a-zA-Z0-9_-]+)/);
  if (challengeMatch) {
    const roomNanoid = challengeMatch[1];
    const params = new URLSearchParams(url.includes('?') ? url.split('?')[1] : '');
    const token = params.get('token') ?? undefined;
    const candidateId = params.get('candidate') ?? undefined; // interviewer passes candidateId to view

    logger.debug('Challenge WS connection', { room: roomNanoid, hasToken: !!token, candidateId });
    handleChallengeConnection(ws, req, roomNanoid, token, candidateId);
    return;
  }

  // Route: /ws/chat/:nanoid — Real-time chat
  const chatMatch = url.match(/^\/ws\/chat\/([a-zA-Z0-9_-]+)/);
  if (chatMatch) {
    const roomNanoid = chatMatch[1];
    const params = new URLSearchParams(url.includes('?') ? url.split('?')[1] : '');
    const token = params.get('token') ?? undefined;

    logger.debug('Chat WS connection', { room: roomNanoid, hasToken: !!token });

    // Validate room access, privacy rules, and ban/kick status
    const access = await validateRoomAccess(roomNanoid, token);
    if ('error' in access) {
      logger.warn('Chat WS connection rejected', { room: roomNanoid, error: access.error });
      ws.close(access.code, access.error);
      return;
    }

    const dbRoomId = access.room.id;
    const { dbUserId: userId, username, avatarUrl } = access.user;

    // Register the chat client
    registerChatClient(ws, roomNanoid, userId, username, avatarUrl);

    // Set up message handler for chat events
    ws.on('message', (data) => {
      try {
        const parsed = JSON.parse(data.toString());
        void handleChatEvent(ws, parsed, roomNanoid, dbRoomId, userId, username, avatarUrl).catch((err) => {
          logger.error('Error handling chat event', { error: (err as Error).message, room: roomNanoid });
        });
      } catch {
        // Ignore malformed messages
      }
    });

    // Clean up on disconnect
    ws.on('close', () => {
      unregisterChatClient(ws);
    });

    // Send welcome message with user info
    ws.send(JSON.stringify({
      type: 'chat:connected',
      payload: { userId, username, avatarUrl },
    }));
    return;
  }

  logger.warn('WS connection rejected: invalid path', { path: url });
  ws.close(4001, 'Invalid path');
}
