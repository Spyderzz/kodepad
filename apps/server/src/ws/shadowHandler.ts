/**
 * Shadow Document WS Handler
 *
 * Connects contributors to their isolated shadow YDoc for editing.
 * The owner can also connect to preview the shadow doc for review.
 *
 * WS path: /ws/shadow/:roomNanoid/:requestId
 */
import type { IncomingMessage } from 'node:http';
import type { WebSocket } from 'ws';
import * as Y from 'yjs';
import { setupWSConnection, docs as yDocs } from 'y-websocket/bin/utils';
import type { WSSharedDoc } from 'y-websocket/bin/utils';

const yDocsMap = yDocs as Map<string, WSSharedDoc | Y.Doc>;
import { verifyToken } from '../services/clerk.js';
import { supabase } from '../services/supabase.js';
import { getOrCreateShadowDoc } from '../services/contributions.js';
import { logger } from '../lib/logger.js';

const shadowDocs = new Map<string, Y.Doc>();

/**
 * Handle a WebSocket connection for shadow doc editing.
 */
export async function handleShadowConnection(
  ws: WebSocket,
  req: IncomingMessage,
  roomNanoid: string,
  requestId: string,
  token?: string,
): Promise<void> {
  try {
    // Resolve user
    let dbUserId: string | null = null;
    let username = 'Contributor';

    if (token) {
      const payload = await verifyToken(token);
      if (payload?.sub) {
        const { data: userData } = await supabase
          .from('users')
          .select('id, username, display_name')
          .eq('clerk_id', payload.sub)
          .single();

        if (userData) {
          dbUserId = userData.id;
          username = userData.display_name ?? userData.username ?? 'Contributor';
        }
      }
    }

    if (!dbUserId) {
      ws.close(4001, 'Authentication required');
      return;
    }

    // Verify the request exists and user is authorized
    const { data: request } = await supabase
      .from('contribution_requests')
      .select('requester_id, status, room_id')
      .eq('id', requestId)
      .single();

    if (!request) {
      ws.close(4004, 'Contribution request not found');
      return;
    }

    if (request.status !== 'approved' && request.status !== 'merged') {
      ws.close(4003, 'Contribution request is not active');
      return;
    }

    // Check authorization: must be the requester OR the room owner
    const { data: member } = await supabase
      .from('room_members')
      .select('role')
      .eq('room_id', request.room_id)
      .eq('user_id', dbUserId)
      .maybeSingle();

    const isRequester = request.requester_id === dbUserId;
    const isOwner = member?.role === 'owner';

    if (!isRequester && !isOwner) {
      ws.close(4003, 'Not authorized to view this shadow document');
      return;
    }

    // Get or create shadow YDoc
    let shadowDoc = shadowDocs.get(requestId);
    if (!shadowDoc) {
      const createdDoc = await getOrCreateShadowDoc(roomNanoid, requestId);
      if (!createdDoc) {
        ws.close(4004, 'Shadow document has expired');
        return;
      }
      shadowDocs.set(requestId, createdDoc);
      shadowDoc = createdDoc;
    }

    // Register with y-websocket docs map so setupWSConnection uses our shadowDoc
    yDocsMap.set(requestId, shadowDoc);

    // Setup WS connection with the shadow doc
    const wsConn = ws as unknown as Parameters<typeof setupWSConnection>[0];
    setupWSConnection(wsConn, req, { gc: true });

    ws.on('close', () => {
      // Don't destroy the shadow doc — it persists in Redis
      // Only clean up if no more clients (could track ref count)
      logger.debug('Shadow WS disconnected', { request_id: requestId, user: username });
    });

    logger.info('Shadow WS connected', { request_id: requestId, room: roomNanoid, user: username });
  } catch (err) {
    logger.error('Shadow WS handler error', { error: (err as Error).message });
    ws.close(5000, 'Internal error');
  }
}
