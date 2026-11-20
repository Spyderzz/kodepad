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
import { Y } from '../lib/yjs.js';
import { setupWSConnection, getYDoc, docs as yDocs } from 'y-websocket/bin/utils';
import type { WSSharedDoc } from 'y-websocket/bin/utils';

const yDocsMap = yDocs as Map<string, WSSharedDoc | Y.Doc>;
import { verifyToken } from '../services/clerk.js';
import { supabase } from '../services/supabase.js';
import { getOrCreateShadowDoc } from '../services/contributions.js';
import { logger } from '../lib/logger.js';

const shadowDocs = new Map<string, Y.Doc>();

/** Ref-count of active WS connections per requestId. */
const shadowRefCounts = new Map<string, number>();

/**
 * Clean up a shadow doc from the in-memory maps and disconnect active sockets.
 * Called externally (e.g. on reject/merge) and internally when ref count drops to 0.
 */
export function cleanupShadowDoc(requestId: string): void {
  const doc = yDocsMap.get(requestId) ?? shadowDocs.get(requestId);
  if (doc) {
    if ('conns' in doc && doc.conns instanceof Map) {
      for (const [conn] of doc.conns) {
        try {
          conn.close(4003, 'Shadow document closed');
        } catch {
          // Socket error
        }
      }
    }
    doc.destroy();
    shadowDocs.delete(requestId);
    shadowRefCounts.delete(requestId);
    yDocsMap.delete(requestId);
    logger.debug('Shadow doc cleaned up', { request_id: requestId });
  }
}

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

    // BUG-014 fix: only allow 'approved' status — 'merged' docs are already consumed
    if (request.status !== 'approved') {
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

    // Get or create shadow WSSharedDoc through y-websocket
    let shadowDoc = yDocsMap.get(requestId);
    if (!shadowDoc) {
      const createdDoc = await getOrCreateShadowDoc(roomNanoid, requestId);
      if (!createdDoc) {
        ws.close(4004, 'Shadow document has expired');
        return;
      }
      // Initialize the shared doc in y-websocket's map
      const sharedDoc = getYDoc(requestId, true);
      const stateUpdate = Y.encodeStateAsUpdate(createdDoc);
      Y.applyUpdate(sharedDoc, stateUpdate);
      createdDoc.destroy();

      // Hook up debounced persistence on the shared doc
      sharedDoc.on('update', () => {
        // Debounced persistence is handled by contributions service
        getOrCreateShadowDoc(roomNanoid, requestId).catch(() => {});
      });

      shadowDoc = sharedDoc;
    }

    // BUG-026 fix: pass docName explicitly so y-websocket finds the correct doc
    // in its internal map rather than deriving a name from the URL path.
    const wsConn = ws as unknown as Parameters<typeof setupWSConnection>[0];
    setupWSConnection(wsConn, req, { docName: requestId, gc: true });

    // BUG-019 fix: ref-count active clients so the shadow doc is cleaned up
    // when no clients remain, preventing unbounded memory growth.
    shadowRefCounts.set(requestId, (shadowRefCounts.get(requestId) ?? 0) + 1);

    ws.on('close', () => {
      const count = (shadowRefCounts.get(requestId) ?? 1) - 1;
      if (count <= 0) {
        // Last client disconnected — clean up the in-memory shadow doc.
        // The authoritative state is still in Redis.
        shadowDocs.delete(requestId);
        shadowRefCounts.delete(requestId);
        yDocsMap.delete(requestId);
        logger.debug('Shadow doc evicted (no clients)', { request_id: requestId });
      } else {
        shadowRefCounts.set(requestId, count);
      }
      logger.debug('Shadow WS disconnected', { request_id: requestId, user: username, remaining: count });
    });

    logger.info('Shadow WS connected', { request_id: requestId, room: roomNanoid, user: username });
  } catch (err) {
    logger.error('Shadow WS handler error', { error: (err as Error).message });
    ws.close(5000, 'Internal error');
  }
}

