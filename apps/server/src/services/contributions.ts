/**
 * Contribution Service — Shadow doc management
 *
 * Handles contribution request lifecycle:
 * 1. Create request (spectator → pending)
 * 2. Approve → fork main YDoc into shadow YDoc, store in Redis
 * 3. Reject → mark rejected, clean up
 * 4. Merge → apply shadow updates to main YDoc
 * 5. Auto-promotion → promote spectator to collaborator after N approved
 */
import * as Y from 'yjs';
import { supabase } from './supabase.js';
import { redis } from './redis.js';
import { logger } from '../lib/logger.js';
import { getRoomState } from '../ws/roomState.js';
import type { ContributionRequestRow } from '../db/schema.js';
import { recordActivity as recordCollegeActivity } from './collegeCommunity.js';

const SHADOW_TTL_MS = 30 * 60 * 1000; // 30 minutes
const DEFAULT_PROMOTION_THRESHOLD = 3;

function shadowKey(roomNanoid: string, requestId: string): string {
  return `shadow:${roomNanoid}:${requestId}`;
}

/**
 * Create a contribution request. Status starts as 'pending'.
 */
export async function createRequest(
  roomId: string,
  requesterId: string,
  message: string = '',
): Promise<ContributionRequestRow> {
  const expiresAt = new Date(Date.now() + SHADOW_TTL_MS);

  const { data, error } = await supabase
    .from('contribution_requests')
    .insert({
      room_id: roomId,
      requester_id: requesterId,
      message,
      status: 'pending',
      expires_at: expiresAt.toISOString(),
    })
    .select()
    .single();

  if (error || !data) {
    logger.error('Failed to create contribution request', { error: error?.message, room_id: roomId });
    throw new Error('Failed to create contribution request');
  }

  return data;
}

/**
 * Approve a request: fork the main room YDoc into a shadow YDoc,
 * store it in Redis, update status to 'approved'.
 */
export async function approveRequest(
  requestId: string,
  roomNanoid: string,
  decidedBy: string,
): Promise<ContributionRequestRow> {
  // Fetch the request
  const { data: request, error: fetchError } = await supabase
    .from('contribution_requests')
    .select('*')
    .eq('id', requestId)
    .single();

  if (fetchError || !request) throw new Error('Request not found');
  if (request.status !== 'pending') throw new Error('Request is not pending');

  // Get the current main room YDoc state
  const roomState = getRoomState(roomNanoid);
  if (!roomState) throw new Error('Room not active — no YDoc state available');

  // Fork: encode main doc state
  const mainState = Y.encodeStateAsUpdate(roomState.yDoc);

  // Store shadow state in Redis with TTL matching the request expiry
  const remainingMs = new Date(request.expires_at).getTime() - Date.now();
  const ttlSeconds = Math.max(60, Math.floor(remainingMs / 1000));

  await redis.set(
    shadowKey(roomNanoid, requestId),
    Buffer.from(mainState).toString('base64'),
    'EX',
    ttlSeconds,
  );

  // Update request status
  const { data, error } = await supabase
    .from('contribution_requests')
    .update({
      status: 'approved',
      decided_at: new Date().toISOString(),
      decided_by: decidedBy,
      shadow_redis_key: shadowKey(roomNanoid, requestId),
    })
    .eq('id', requestId)
    .select()
    .single();

  if (error || !data) {
    logger.error('Failed to approve contribution request', { error: error?.message, request_id: requestId });
    throw new Error('Failed to approve request');
  }

  return data;
}

/**
 * Reject a contribution request (no shadow doc needed).
 */
export async function rejectRequest(
  requestId: string,
  decidedBy: string,
): Promise<ContributionRequestRow> {
  const { data, error } = await supabase
    .from('contribution_requests')
    .update({
      status: 'rejected',
      decided_at: new Date().toISOString(),
      decided_by: decidedBy,
    })
    .eq('id', requestId)
    .select()
    .single();

  if (error || !data) throw new Error('Failed to reject request');

  return data;
}

/**
 * Merge a shadow doc back into the main room YDoc.
 * The shadow doc accumulates edits from the contributor;
 * we read it from Redis and apply it to the main YDoc.
 */
export async function mergeRequest(
  requestId: string,
  roomNanoid: string,
): Promise<ContributionRequestRow> {
  const { data: request, error: fetchError } = await supabase
    .from('contribution_requests')
    .select('*')
    .eq('id', requestId)
    .single();

  if (fetchError || !request) throw new Error('Request not found');
  if (request.status !== 'approved') throw new Error('Request is not approved');

  const roomState = getRoomState(roomNanoid);
  if (!roomState) throw new Error('Room not active');

  // Read shadow state from Redis
  const shadowBase64 = await redis.get(shadowKey(roomNanoid, requestId));
  if (!shadowBase64) {
    // Shadow expired — still mark as merged but note the data loss
    logger.warn('Shadow doc expired before merge', { request_id: requestId, room: roomNanoid });
  } else {
    // Decode and apply shadow updates to main doc
    const shadowBuffer = Buffer.from(shadowBase64, 'base64');
    const shadowUpdate = new Uint8Array(shadowBuffer);

    // The shadow update is the state from when it was forked.
    // We need to compute what changed since fork.
    // Use Yjs diff: encodeStateAsUpdate(mainDoc, encodedShadowState)
    // This produces only the incremental changes needed to bring shadow to main state
    const shadowDoc = new Y.Doc();
    Y.applyUpdate(shadowDoc, shadowUpdate);

    // Encode what the shadow doc has that main doesn't
    // Y.encodeStateAsUpdate(yDoc, encodedStateVector) produces the delta
    const mainSv = Y.encodeStateVector(roomState.yDoc);
    const shadowDelta = Y.encodeStateAsUpdate(shadowDoc, mainSv);

    if (shadowDelta.length > 0) {
      Y.applyUpdate(roomState.yDoc, shadowDelta);
      logger.info('Merged shadow doc into main', { request_id: requestId, room: roomNanoid, bytes: shadowDelta.length });
    }

    shadowDoc.destroy();
  }

  // Clean up Redis
  await redis.del(shadowKey(roomNanoid, requestId));

  // Update request status
  const { data, error } = await supabase
    .from('contribution_requests')
    .update({
      status: 'merged',
      merged_at: new Date().toISOString(),
    })
    .eq('id', requestId)
    .select()
    .single();

  if (error || !data) throw new Error('Failed to update request');

  // Record college leaderboard activity if room is a college room
  try {
    const { data: room } = await supabase
      .from('rooms')
      .select('room_type, owner_id')
      .eq('id', request.room_id)
      .single();

    if (room?.room_type === 'college') {
      // Get college_id from the room owner's college membership
      const { data: collegeMember } = await supabase
        .from('college_members')
        .select('college_id')
        .eq('user_id', room.owner_id)
        .maybeSingle();

      if (collegeMember?.college_id) {
        const { recordActivity } = await import('./collegeCommunity.js');
        await recordActivity(collegeMember.college_id, request.requester_id, 'contribution_approved', 20);
      }
    }
  } catch (collegeErr) {
    logger.debug('Could not record college activity for contribution', { error: (collegeErr as Error).message });
  }

  return data;
}

/**
 * Get the diff between main doc and shadow doc for a request.
 * Returns both states as base64-encoded Yjs updates.
 */
export async function getDiff(
  requestId: string,
  roomNanoid: string,
): Promise<{ main_state_base64: string; shadow_state_base64: string } | null> {
  const roomState = getRoomState(roomNanoid);
  if (!roomState) return null;

  const shadowBase64 = await redis.get(shadowKey(roomNanoid, requestId));
  if (!shadowBase64) return null;

  const mainState = Y.encodeStateAsUpdate(roomState.yDoc);
  const mainBase64 = Buffer.from(mainState).toString('base64');

  return { main_state_base64: mainBase64, shadow_state_base64: shadowBase64 };
}

/**
 * Get or create a shadow Y.Doc for a contributor.
 * Used by the WS handler to connect contributors to their shadow doc.
 */
export async function getOrCreateShadowDoc(
  roomNanoid: string,
  requestId: string,
): Promise<Y.Doc | null> {
  const shadowBase64 = await redis.get(shadowKey(roomNanoid, requestId));
  if (!shadowBase64) return null;

  const shadowBuffer = Buffer.from(shadowBase64, 'base64');
  const shadowUpdate = new Uint8Array(shadowBuffer);

  const shadowDoc = new Y.Doc();
  Y.applyUpdate(shadowDoc, shadowUpdate);

  // Subscribe to updates and persist back to Redis
  shadowDoc.on('update', async (_update: Uint8Array) => {
    // Encode the full shadow state and persist to Redis
    // This overwrites the previous state with the latest
    const fullState = Y.encodeStateAsUpdate(shadowDoc);
    const remaining = await getRemainingTtl(requestId, roomNanoid);
    if (remaining > 0) {
      redis.set(
        shadowKey(roomNanoid, requestId),
        Buffer.from(fullState).toString('base64'),
        'EX',
        Math.max(60, remaining),
      ).catch((err) => logger.error('Failed to persist shadow doc update', { error: err.message }));
    }
  });

  return shadowDoc;
}

async function getRemainingTtl(requestId: string, roomNanoid: string): Promise<number> {
  try {
    const ttl = await redis.ttl(shadowKey(roomNanoid, requestId));
    return typeof ttl === 'number' && ttl > 0 ? ttl : 1800;
  } catch {
    return 1800;
  }
}

/**
 * Handle auto-promotion: check if a user has reached the approval threshold
 * and promote them to collaborator if so.
 */
export async function checkAutoPromotion(
  roomId: string,
  userId: string,
  roomNanoid: string,
): Promise<boolean> {
  // Get or increment approved count
  const { data: stats } = await supabase
    .from('contributor_stats')
    .select('approved_count')
    .eq('room_id', roomId)
    .eq('user_id', userId)
    .maybeSingle();

  const approvedCount = (stats?.approved_count ?? 0) + 1;

  // Upsert the incremented count
  await supabase
    .from('contributor_stats')
    .upsert({
      room_id: roomId,
      user_id: userId,
      approved_count: approvedCount,
    }, { onConflict: 'room_id,user_id' });

  // Get threshold from room
  const { data: room } = await supabase
    .from('rooms')
    .select('contribution_threshold')
    .eq('id', roomId)
    .single();

  const threshold = room?.contribution_threshold ?? DEFAULT_PROMOTION_THRESHOLD;

  if (approvedCount >= threshold) {
    // Promote to collaborator
    const { error } = await supabase
      .from('room_members')
      .update({ role: 'collaborator' })
      .eq('room_id', roomId)
      .eq('user_id', userId);

    if (error) {
      logger.error('Failed to auto-promote contributor', { error: error.message, room_id: roomId, user_id: userId });
      return false;
    }

    logger.info('Auto-promoted contributor to collaborator', {
      room_id: roomId,
      user_id: userId,
      approved_count: approvedCount,
      threshold,
    });

    return true;
  }

  return false;
}

export { SHADOW_TTL_MS, DEFAULT_PROMOTION_THRESHOLD };
