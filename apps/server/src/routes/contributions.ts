/**
 * Contribution Routes — Shadow doc contribution flow
 *
 * POST   /:nanoid/contributions           — Request to contribute
 * GET    /:nanoid/contributions           — List pending requests (owner)
 * GET    /:nanoid/contributions/:id       — Get single request
 * POST   /:nanoid/contributions/:id/approve  — Approve → fork shadow doc
 * POST   /:nanoid/contributions/:id/reject   — Reject
 * GET    /:nanoid/contributions/:id/diff     — Get diff for review
 */
import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { supabase } from '../services/supabase.js';
import { logger } from '../lib/logger.js';
import * as contribService from '../services/contributions.js';
import type { RoomRow } from '../db/schema.js';

const router = Router();

// ─── Helpers ───────────────────────────────────────────────────

function getUserId(req: Record<string, unknown>): string | null {
  const user = req.user as { sub: string } | undefined;
  return user?.sub ?? null;
}

function requireUserId(req: Record<string, unknown>): string {
  const userId = getUserId(req);
  if (!userId) {
    throw { statusCode: 401, code: 'UNAUTHORIZED', message: 'Authentication required' };
  }
  return userId;
}

/**
 * Resolve the Supabase `users.id` for a Clerk sub, or null when the user has not
 * synced. Used by the non-owner routes (request-to-contribute, diff view) that
 * need a db id without the owner-only verification.
 */
async function resolveDbUserId(clerkId: string): Promise<string | null> {
  const { data } = await supabase
    .from('users')
    .select('id')
    .eq('clerk_id', clerkId)
    .single();
  return data?.id ?? null;
}

/**
 * Resolve a room plus the calling user's own membership in one PostgREST query,
 * matching the optimized `findRoomForCaller` / `verifyOwnership` pattern used in
 * rooms.ts (which replaced three sequential round trips). Returns null if the
 * room is missing, and throws a structured 404/403 when the caller is not the
 * room owner.
 */
async function verifyOwnership(
  nanoid: string,
  clerkId: string,
): Promise<{ room: RoomRow; dbUserId: string }> {
  const { data } = await supabase
    .from('rooms')
    .select('*, room_members(role, user_id, users!inner(clerk_id, id))')
    .eq('nanoid', nanoid)
    .eq('room_members.users.clerk_id', clerkId)
    .maybeSingle();

  if (!data) {
    throw { statusCode: 404, code: 'NOT_FOUND', message: 'Room not found' };
  }

  const { room_members: members, ...room } = data as unknown as RoomRow & {
    room_members?: Array<{ role: string; user_id: string }> | null;
  };

  const membership = members?.[0] ?? null;
  if (!membership) {
    throw { statusCode: 403, code: 'FORBIDDEN', message: 'Only the room owner can perform this action' };
  }
  if (membership.role !== 'owner') {
    throw { statusCode: 403, code: 'FORBIDDEN', message: 'Only the room owner can perform this action' };
  }

  return { room: room as RoomRow, dbUserId: membership.user_id };
}

// ─── POST /api/v1/rooms/:nanoid/contributions ──────────────
// Request to contribute (spectator → pending)

router.post('/:nanoid/contributions', requireAuth, async (req, res, next) => {
  try {
    const clerkId = requireUserId(req as unknown as Record<string, unknown>);
    const dbUserId = await resolveDbUserId(clerkId);
    if (!dbUserId) {
      res.status(400).json({ success: false, error: { code: 'USER_NOT_SYNCED', message: 'Account not synced' } });
      return;
    }

    const nanoid = req.params.nanoid as string;
    const { data: room } = await supabase
      .from('rooms')
      .select('id')
      .eq('nanoid', nanoid)
      .maybeSingle();
    if (!room) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Room not found' } });
      return;
    }

    // Check user is a spectator (only spectators can request to contribute)
    const { data: member } = await supabase
      .from('room_members')
      .select('role')
      .eq('room_id', room.id)
      .eq('user_id', dbUserId)
      .maybeSingle();
    const role = member?.role ?? null;
    if (!role || role === 'owner') {
      res.status(400).json({ success: false, error: { code: 'INVALID_ROLE', message: 'Only spectators can request to contribute' } });
      return;
    }
    if (role === 'banned') {
      res.status(403).json({ success: false, error: { code: 'BANNED', message: 'You are banned from this room' } });
      return;
    }
    if (role === 'collaborator') {
      res.status(400).json({ success: false, error: { code: 'ALREADY_COLLABORATOR', message: 'You are already a collaborator' } });
      return;
    }

    // Check no pending request from this user
    const { data: existing } = await supabase
      .from('contribution_requests')
      .select('id, status')
      .eq('room_id', room.id)
      .eq('requester_id', dbUserId)
      .in('status', ['pending', 'approved'])
      .maybeSingle();

    if (existing) {
      res.status(409).json({ success: false, error: { code: 'REQUEST_EXISTS', message: 'You already have a pending contribution request' } });
      return;
    }

    const { message } = req.body ?? {};
    const request = await contribService.createRequest(room.id, dbUserId, message ?? '');

    res.status(201).json({ success: true, data: request });
  } catch (err: unknown) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode) {
      res.status(e.statusCode).json({ success: false, error: { code: e.code, message: e.message } });
      return;
    }
    next(err);
  }
});

// ─── GET /api/v1/rooms/:nanoid/contributions ──────────────
// List contribution requests for a room (owner)

router.get('/:nanoid/contributions', requireAuth, async (req, res, next) => {
  try {
    const clerkId = requireUserId(req as unknown as Record<string, unknown>);
    const nanoid = req.params.nanoid as string;

    const { room } = await verifyOwnership(nanoid, clerkId);

    const { data, error } = await supabase
      .from('contribution_requests')
      .select(`*, users!inner(id, username, display_name, avatar_url)`)
      .eq('room_id', room.id)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      logger.error('Failed to list contributions', { error: error.message, room_id: room.id });
      res.status(500).json({ success: false, error: { code: 'QUERY_FAILED', message: 'Failed to list contributions' } });
      return;
    }

    const requests = (data ?? []).map((r: Record<string, unknown>) => ({
      id: r.id,
      room_id: r.room_id,
      requester_id: r.requester_id,
      status: r.status,
      message: r.message,
      created_at: r.created_at,
      expires_at: r.expires_at,
      decided_at: r.decided_at,
      decided_by: r.decided_by,
      merged_at: r.merged_at,
      requester: (r.users as Record<string, unknown>) ?? {},
    }));

    res.json({ success: true, data: requests });
  } catch (err: unknown) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode) {
      res.status(e.statusCode).json({ success: false, error: { code: e.code, message: e.message } });
      return;
    }
    next(err);
  }
});

// ─── POST /api/v1/rooms/:nanoid/contributions/:id/approve ─
// Approve → create shadow doc

router.post('/:nanoid/contributions/:id/approve', requireAuth, async (req, res, next) => {
  try {
    const clerkId = requireUserId(req as unknown as Record<string, unknown>);
    const nanoid = req.params.nanoid as string;
    const requestId = req.params.id as string;

    // Only owner can approve. verifyOwnership already resolved the owner's db id.
    const { dbUserId } = await verifyOwnership(nanoid, clerkId);

    const request = await contribService.approveRequest(requestId, nanoid, dbUserId);

    res.json({ success: true, data: request });
  } catch (err: unknown) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode) {
      res.status(e.statusCode).json({ success: false, error: { code: e.code, message: e.message } });
      return;
    }
    next(err);
  }
});

// ─── POST /api/v1/rooms/:nanoid/contributions/:id/reject ──
// Reject

router.post('/:nanoid/contributions/:id/reject', requireAuth, async (req, res, next) => {
  try {
    const clerkId = requireUserId(req as unknown as Record<string, unknown>);
    const nanoid = req.params.nanoid as string;
    const requestId = req.params.id as string;

    // Only owner can reject. verifyOwnership already resolved the owner's db id.
    const { dbUserId } = await verifyOwnership(nanoid, clerkId);

    const request = await contribService.rejectRequest(requestId, dbUserId);

    res.json({ success: true, data: request });
  } catch (err: unknown) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode) {
      res.status(e.statusCode).json({ success: false, error: { code: e.code, message: e.message } });
      return;
    }
    next(err);
  }
});

// ─── POST /api/v1/rooms/:nanoid/contributions/:id/merge ──
// Merge shadow doc into main

router.post('/:nanoid/contributions/:id/merge', requireAuth, async (req, res, next) => {
  try {
    const clerkId = requireUserId(req as unknown as Record<string, unknown>);
    const nanoid = req.params.nanoid as string;
    const requestId = req.params.id as string;

    const { room } = await verifyOwnership(nanoid, clerkId);
    const request = await contribService.mergeRequest(requestId, nanoid);

    // Auto-promotion check
    if (request.requester_id) {
      await contribService.checkAutoPromotion(room.id, request.requester_id, nanoid);
    }

    res.json({ success: true, data: request });
  } catch (err: unknown) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode) {
      res.status(e.statusCode).json({ success: false, error: { code: e.code, message: e.message } });
      return;
    }
    next(err);
  }
});

// ─── GET /api/v1/rooms/:nanoid/contributions/:id/diff ────
// Get diff for review

router.get('/:nanoid/contributions/:id/diff', requireAuth, async (req, res, next) => {
  try {
    const nanoid = req.params.nanoid as string;
    const requestId = req.params.id as string;

    const clerkId = getUserId(req as unknown as Record<string, unknown>);
    if (!clerkId) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required' } });
      return;
    }

    const dbUserId = await resolveDbUserId(clerkId);
    if (!dbUserId) {
      res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found' } });
      return;
    }

    // Verify the caller is either the room owner or the contribution requester.
    // The contribution request is fetched first so both paths share one query.
    const { data: request } = await supabase
      .from('contribution_requests')
      .select('room_id, requester_id, rooms!inner(nanoid, owner_id)')
      .eq('id', requestId)
      .eq('rooms.nanoid', nanoid)
      .maybeSingle();

    if (!request) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Contribution request not found' } });
      return;
    }

    // `rooms!inner(...)` on a belongs-to FK returns a single object, not an
    // array — indexing [0] would always be undefined and the ownership check
    // would fail for the room owner.
    const isOwner = (request.rooms as unknown as { owner_id: string } | undefined)?.owner_id === dbUserId;
    const isRequester = request.requester_id === dbUserId;
    if (!isOwner && !isRequester) {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Only the room owner or the contributor can view this diff' } });
      return;
    }

    const diff = await contribService.getDiff(requestId, nanoid);
    if (!diff) {
      res.status(404).json({ success: false, error: { code: 'DIFF_UNAVAILABLE', message: 'Diff not available — shadow doc may have expired' } });
      return;
    }

    res.json({ success: true, data: diff });
  } catch (err) {
    next(err);
  }
});

export default router;
