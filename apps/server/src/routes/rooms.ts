import { Router } from 'express';
import crypto from 'node:crypto';
import { requireAuth, optionalAuth } from '../middleware/auth.js';
import { supabase } from '../services/supabase.js';
import { logger } from '../lib/logger.js';
import { invalidateCachedRoom, invalidateCachedRoomAccess } from '../lib/cache.js';
import { publishUserEjection } from '../services/redis.js';
import { ejectUserFromRoomLocal } from '../ws/yjsHandler.js';
import type { RoomRow } from '../db/schema.js';

const router = Router();

// ─── Helpers ───────────────────────────────────────────────────

/**
 * URL-safe alphabet for nanoid-style IDs.
 * 64 characters → 6 bits per char → 12 chars = 72 bits, 16 chars = 96 bits.
 */
const NANOID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/**
 * Generate a cryptographically secure URL-safe short ID.
 * 12 chars for room nanoids (72 bits of entropy).
 * 16 chars for invite codes (96 bits — brute-force resistant).
 */
function generateNanoid(length: number = 12): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let id = '';
  for (let i = 0; i < length; i++) {
    id += NANOID_ALPHABET[bytes[i] & 63];
  }
  return id;
}

/**
 * Return the authenticated user's Clerk sub (userId) or null.
 */
function getUserId(req: Record<string, unknown>): string | null {
  const user = req.user as { sub: string } | undefined;
  return user?.sub ?? null;
}

/**
 * Return the authenticated user's Clerk sub; throw a structured 401 if absent.
 */
function requireUserId(req: Record<string, unknown>): string {
  const userId = getUserId(req);
  if (!userId) {
    throw Object.assign(new Error('Authentication required'), {
      statusCode: 401,
      code: 'UNAUTHORIZED',
    });
  }
  return userId;
}

/**
 * Look up the Supabase `users.id` for a given Clerk sub.
 * Returns null if the user hasn't been synced yet.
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
 * Fetch a room row by nanoid.  Returns null when not found.
 */
async function findRoomByNanoid(nanoid: string): Promise<RoomRow | null> {
  const { data } = await supabase
    .from('rooms')
    .select('*')
    .eq('nanoid', nanoid)
    .maybeSingle();
  return data;
}

/**
 * A room plus the calling user's own `room_members` row, in one query.
 *
 * `room_members` is a left embed, so a room the caller has never joined still
 * comes back. The nested `users!inner` is what a Clerk sub can be matched
 * against -- `room_members` stores a Supabase `users.id`, and a request only
 * carries the sub -- and being inner is what narrows the array to the caller's
 * own row rather than the room's whole roster.
 */
const ROOM_WITH_CALLER = '*, room_members(role, user_id, users!inner(clerk_id))';

/** The caller's membership, as `ROOM_WITH_CALLER` embeds it. */
interface CallerMembership {
  role: string;
  user_id: string;
}

/**
 * Fetch a room by nanoid together with the caller's membership in it.
 *
 * Owner-only routes used to spend three sequential round trips here -- the room,
 * the caller's `users.id`, then their `room_members` row -- before the handler
 * ran the query it was actually called for. Each waited on the one before it,
 * and two of the three asked what this single join already answers.
 *
 * The embed is stripped off the room that comes back, so handlers can keep
 * spreading it straight into a response body.
 */
async function findRoomForCaller(
  nanoid: string,
  clerkId: string | null,
): Promise<{ room: RoomRow; membership: CallerMembership | null } | null> {
  // An anonymous caller has no membership to embed, and filtering on a missing
  // clerk id would ask PostgREST for `clerk_id=eq.null`.
  if (!clerkId) {
    const room = await findRoomByNanoid(nanoid);
    return room ? { room, membership: null } : null;
  }

  const { data } = await supabase
    .from('rooms')
    .select(ROOM_WITH_CALLER)
    .eq('nanoid', nanoid)
    .eq('room_members.users.clerk_id', clerkId)
    .maybeSingle();

  if (!data) return null;

  const { room_members: members, ...room } = data as unknown as RoomRow & {
    room_members?: CallerMembership[] | null;
  };

  return { room: room as RoomRow, membership: members?.[0] ?? null };
}

/**
 * Verify that `clerkId` is the owner of the room identified by `nanoid`.
 * Returns the room row and the resolved db user id on success.
 * Throws structured-error objects (caught by the try/catch in each handler).
 */
async function verifyOwnership(
  nanoid: string,
  clerkId: string,
): Promise<{ room: RoomRow; dbUserId: string }> {
  const found = await findRoomForCaller(nanoid, clerkId);
  if (!found) {
    throw { statusCode: 404, code: 'NOT_FOUND', message: 'Room not found' };
  }

  const { room, membership } = found;

  if (!membership) {
    // An empty embed means both "never joined this room" and "no `users` row at
    // all", and those two answer differently. Only this path -- a request that
    // is about to be refused either way -- pays for a query to tell them apart.
    const dbUserId = await resolveDbUserId(clerkId);
    if (!dbUserId) {
      throw { statusCode: 404, code: 'USER_NOT_FOUND', message: 'User not found in database' };
    }
    throw { statusCode: 403, code: 'FORBIDDEN', message: 'Only the room owner can perform this action' };
  }

  if (membership.role !== 'owner') {
    throw { statusCode: 403, code: 'FORBIDDEN', message: 'Only the room owner can perform this action' };
  }

  return { room, dbUserId: membership.user_id };
}

// ─── POST /api/v1/rooms ───────────────────────────────────────
// Create a new room.

router.post('/', requireAuth, async (req, res, next) => {
  try {
    const clerkId = requireUserId(req as unknown as Record<string, unknown>);
    const dbUserId = await resolveDbUserId(clerkId);
    if (!dbUserId) {
      res.status(400).json({
        success: false,
        error: { code: 'USER_NOT_SYNCED', message: 'Your account has not been synced. Please sign in again.' },
      });
      return;
    }

    const { title, room_type, description, language, tags } = req.body ?? {};

    if (!title || typeof title !== 'string' || title.trim().length === 0) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION', message: 'Title is required' },
      });
      return;
    }

    const validTypes = ['public', 'private', 'college', 'challenge', 'showcase'];
    if (room_type && !validTypes.includes(room_type)) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION', message: `Invalid room_type. Must be one of: ${validTypes.join(', ')}` },
      });
      return;
    }

    // College rooms require college verification
    if (room_type === 'college') {
      const { data: user } = await supabase
        .from('users')
        .select('college_verified_at')
        .eq('id', dbUserId)
        .single();

      if (!user?.college_verified_at) {
        res.status(403).json({
          success: false,
          error: { code: 'COLLEGE_NOT_VERIFIED', message: 'You must verify your college email to create college rooms' },
        });
        return;
      }
    }

    const nanoid = generateNanoid(12);

    // Insert room and owner membership atomically so a process crash or
    // network drop between the two inserts cannot leave an orphaned room
    // whose owner cannot be resolved.
    let room: RoomRow | null = null;

    const { data: rpcRoom, error: rpcError } = await supabase
      .rpc('create_room_with_owner', {
        p_nanoid: nanoid,
        p_title: title.trim(),
        p_description: description?.trim() ?? '',
        p_room_type: room_type ?? 'public',
        p_language: language ?? 'python',
        p_tags: Array.isArray(tags)
          ? tags.slice(0, 20).map((t: unknown) => String(t).slice(0, 50).trim()).filter(Boolean)
          : [],
        p_owner_id: dbUserId,
        p_spectator_delay: 7,
        p_is_live: true,
      })
      .select()
      .single();

    if (rpcRoom && !rpcError) {
      room = rpcRoom as RoomRow;
    } else {
      logger.warn('RPC create_room_with_owner failed, trying direct insert fallback', {
        error: rpcError?.message,
      });

      const { data: insertedRoom, error: insertError } = await supabase
        .from('rooms')
        .insert({
          nanoid,
          title: title.trim(),
          description: description?.trim() ?? '',
          room_type: room_type ?? 'public',
          language: language ?? 'python',
          tags: Array.isArray(tags)
            ? tags.slice(0, 20).map((t: unknown) => String(t).slice(0, 50).trim()).filter(Boolean)
            : [],
          owner_id: dbUserId,
          spectator_delay: 7,
          is_live: true,
        })
        .select()
        .single();

      if (insertError || !insertedRoom) {
        logger.error('Failed to create room', { error: insertError?.message, rpcError: rpcError?.message });
        res.status(500).json({
          success: false,
          error: { code: 'CREATE_FAILED', message: 'Failed to create room' },
        });
        return;
      }

      await supabase.from('room_members').insert({
        room_id: insertedRoom.id,
        user_id: dbUserId,
        role: 'owner',
      });

      room = insertedRoom as RoomRow;
    }

    // Record college leaderboard activity for college room creation
    if (room.room_type === 'college') {
      try {
        const { data: membership } = await supabase
          .from('college_members')
          .select('college_id')
          .eq('user_id', dbUserId)
          .maybeSingle();

        if (membership?.college_id) {
          const { recordCollegeActivity } = await import('../services/discovery.js');
          await recordCollegeActivity(membership.college_id, dbUserId, 'room_create', 10);
        }
      } catch (collegeErr) {
        logger.debug('Could not record college activity for room creation', { error: (collegeErr as Error).message });
      }
    }

    res.status(201).json({ success: true, data: room });
  } catch (err: unknown) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode) {
      res.status(e.statusCode).json({
        success: false,
        error: { code: e.code ?? 'ERROR', message: e.message ?? 'An error occurred' },
      });
      return;
    }
    next(err);
  }
});

// ─── GET /api/v1/rooms ────────────────────────────────────────
// List public rooms.

router.get('/', optionalAuth, async (req, res, next) => {
  try {
    const { data: rooms, error } = await supabase
      .from('rooms')
      .select('id, nanoid, title, description, room_type, language, tags, is_live, owner_id, spectator_delay, created_at, closed_at, room_members(count), owner:users!owner_id(id, username, display_name, avatar_url)')
      .eq('is_live', true)
      .eq('room_type', 'public')
      .is('closed_at', null)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      logger.error('Failed to list rooms', { error: error.message });
      res.status(500).json({
        success: false,
        error: { code: 'QUERY_FAILED', message: 'Failed to list rooms' },
      });
      return;
    }

    const data = (rooms ?? []).map((r: Record<string, unknown>) => ({
      ...r,
      member_count: ((r.room_members as Array<{ count: number }>) ?? [])[0]?.count ?? 0,
      room_members: undefined, // strip the aggregate shape
    }));

    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/v1/rooms/:nanoid ────────────────────────────────
// Get room details by nanoid.

router.get('/:nanoid', optionalAuth, async (req, res, next) => {
  try {
    const nanoid = req.params.nanoid as string;
    const clerkId = getUserId(req as unknown as Record<string, unknown>);

    // Single query for room and member roster with users profile join
    const { data: roomWithMembers, error } = await supabase
      .from('rooms')
      .select(`
        *,
        owner:users!owner_id(id, username, display_name, avatar_url),
        room_members(
          id, room_id, user_id, role, joined_at,
          users!inner(id, username, display_name, avatar_url)
        )
      `)
      .eq('nanoid', nanoid)
      .maybeSingle();

    if (error || !roomWithMembers) {
      if (error) {
        logger.error('Failed to fetch room by nanoid', { error: error.message, nanoid });
      }
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Room not found' },
      });
      return;
    }

    const { room_members: members, ...room } = roomWithMembers as unknown as RoomRow & {
      owner?: { id: string; username: string; display_name: string | null; avatar_url: string | null } | null;
      room_members?: Array<Record<string, unknown>> | null;
    };

    const memberList = members ?? [];

    let isOwner = false;
    let userRole: 'owner' | 'collaborator' | 'spectator' = 'spectator';
    let dbUserId: string | null = null;

    if (clerkId) {
      dbUserId = await resolveDbUserId(clerkId);
      if (dbUserId) {
        if (room.owner_id === dbUserId) {
          isOwner = true;
          userRole = 'owner';
        } else {
          const userMember = memberList.find((m) => (m.user_id as string) === dbUserId);
          userRole = (userMember?.role as 'collaborator' | 'spectator') ?? 'spectator';
        }
      }
    }

    // Private and college rooms must not leak their metadata or member roster to
    // unauthenticated callers or to non-members. This is the same access gate the
    // WS join path and the /locks and /messages routes enforce.
    if (room.room_type === 'private' || room.room_type === 'college') {
      if (!clerkId) {
        res.status(401).json({
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'Authentication required for this room' },
        });
        return;
      }

      const isMember = dbUserId !== null && memberList.some((m) => (m.user_id as string) === dbUserId);
      if (!isMember) {
        res.status(403).json({
          success: false,
          error: { code: 'FORBIDDEN', message: 'You must join this room before viewing its details' },
        });
        return;
      }
    }
    res.json({
      success: true,
      data: {
        ...room,
        is_owner: isOwner,
        user_role: userRole,
        member_count: memberList.length,
        members: memberList,
      },
    });
  } catch (err) {
    next(err);
  }
});

// ─── PATCH /api/v1/rooms/:nanoid ──────────────────────────────
// Update room settings (owner only).

router.patch('/:nanoid', requireAuth, async (req, res, next) => {
  try {
    const clerkId = requireUserId(req as unknown as Record<string, unknown>);
    const nanoid = req.params.nanoid as string;
    const { room, dbUserId } = await verifyOwnership(nanoid, clerkId);

    const allowedFields = ['title', 'description', 'language', 'tags', 'is_live', 'room_type', 'spectator_delay'];
    const updates: Record<string, unknown> = {};

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    }

    // Validate room_type if being updated
    if (updates.room_type) {
      const validTypes = ['public', 'private', 'college', 'challenge', 'showcase'];
      if (!validTypes.includes(updates.room_type as string)) {
        res.status(400).json({
          success: false,
          error: { code: 'VALIDATION', message: 'Invalid room_type' },
        });
        return;
      }

      // BUG-004 fix: college rooms require college verification
      if (updates.room_type === 'college') {
        const { data: ownerUser } = await supabase
          .from('users')
          .select('college_verified_at')
          .eq('id', dbUserId)
          .single();

        if (!ownerUser?.college_verified_at) {
          res.status(403).json({
            success: false,
            error: { code: 'COLLEGE_NOT_VERIFIED', message: 'You must verify your college email to set room type to college' },
          });
          return;
        }
      }
    }

    // Validate spectator_delay bounds (stored as seconds)
    if (updates.spectator_delay !== undefined) {
      const delay = Number(updates.spectator_delay);
      if (!Number.isFinite(delay) || delay < 0 || delay > 60) {
        res.status(400).json({
          success: false,
          error: { code: 'VALIDATION', message: 'spectator_delay must be a number between 0 and 60 (seconds)' },
        });
        return;
      }
      updates.spectator_delay = Math.round(delay);
    }

    // Validate tags size and content
    if (updates.tags !== undefined) {
      if (!Array.isArray(updates.tags)) {
        res.status(400).json({
          success: false,
          error: { code: 'VALIDATION', message: 'tags must be an array' },
        });
        return;
      }
      updates.tags = (updates.tags as unknown[]).slice(0, 20).map((t: unknown) => String(t).slice(0, 50).trim()).filter(Boolean);
    }

    if (Object.keys(updates).length === 0) {
      res.status(400).json({
        success: false,
        error: { code: 'NO_FIELDS', message: 'No valid fields to update' },
      });
      return;
    }

    const { data, error } = await supabase
      .from('rooms')
      .update(updates)
      .eq('id', room.id)
      .select()
      .single();

    if (error) {
      logger.error('Failed to update room', { error: error.message, room_id: room.id });
      res.status(500).json({
        success: false,
        error: { code: 'UPDATE_FAILED', message: 'Failed to update room' },
      });
      return;
    }

    invalidateCachedRoom(nanoid);
    res.json({ success: true, data });
  } catch (err: unknown) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode) {
      res.status(e.statusCode).json({
        success: false,
        error: { code: e.code ?? 'ERROR', message: e.message ?? 'An error occurred' },
      });
      return;
    }
    next(err);
  }
});

// ─── DELETE /api/v1/rooms/:nanoid ─────────────────────────────
// Soft-delete a room (owner only).

router.delete('/:nanoid', requireAuth, async (req, res, next) => {
  try {
    const clerkId = requireUserId(req as unknown as Record<string, unknown>);
    const nanoid = req.params.nanoid as string;
    const { room } = await verifyOwnership(nanoid, clerkId);

    const { error } = await supabase
      .from('rooms')
      .update({ closed_at: new Date().toISOString(), is_live: false })
      .eq('id', room.id);

    if (error) {
      logger.error('Failed to soft-delete room', { error: error.message, room_id: room.id });
      res.status(500).json({
        success: false,
        error: { code: 'DELETE_FAILED', message: 'Failed to delete room' },
      });
      return;
    }

    invalidateCachedRoom(nanoid);
    // Clean up the in-memory Yjs doc + recording for this room
    try {
      const { cleanupRoom } = await import('../ws/yjsHandler.js');
      await cleanupRoom(nanoid).catch(() => {});
    } catch {
      // Best-effort — the room row is already closed
    }

    res.json({ success: true, data: { message: 'Room deleted' } });
  } catch (err: unknown) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode) {
      res.status(e.statusCode).json({
        success: false,
        error: { code: e.code ?? 'ERROR', message: e.message ?? 'An error occurred' },
      });
      return;
    }
    next(err);
  }
});

// ─── POST /api/v1/rooms/:nanoid/close ─────────────────────────
// Close a room and deactivate it (owner only).

router.post('/:nanoid/close', requireAuth, async (req, res, next) => {
  try {
    const clerkId = requireUserId(req as unknown as Record<string, unknown>);
    const nanoid = req.params.nanoid as string;
    const { room } = await verifyOwnership(nanoid, clerkId);

    const now = new Date().toISOString();

    // TODO: When Yjs persistence is integrated, save a final snapshot before closing.
    // const snapshot = await captureYjsSnapshot(room.id);

    const { error } = await supabase
      .from('rooms')
      .update({ closed_at: now, is_live: false })
      .eq('id', room.id);

    if (error) {
      logger.error('Failed to close room', { error: error.message, room_id: room.id });
      res.status(500).json({
        success: false,
        error: { code: 'CLOSE_FAILED', message: 'Failed to close room' },
      });
      return;
    }

    invalidateCachedRoom(nanoid);
    // Clean up the in-memory Yjs doc + recording for this room (best-effort)
    try {
      const { cleanupRoom } = await import('../ws/yjsHandler.js');
      await cleanupRoom(nanoid).catch(() => {});
    } catch {
      // Best-effort — the room row is already closed
    }

    res.json({
      success: true,
      data: {
        message: 'Room closed',
        closed_at: now,
        // snapshot_id: snapshot?.id ?? null,  // TODO: include after Yjs integration
      },
    });
  } catch (err: unknown) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode) {
      res.status(e.statusCode).json({
        success: false,
        error: { code: e.code ?? 'ERROR', message: e.message ?? 'An error occurred' },
      });
      return;
    }
    next(err);
  }
});

// ─── POST /api/v1/rooms/:nanoid/join ──────────────────────────
// Join a room.

router.post('/:nanoid/join', optionalAuth, async (req, res, next) => {
  try {
    const clerkId = getUserId(req as unknown as Record<string, unknown>);
    const nanoid = req.params.nanoid as string;

    // One query for the room and the caller's place in it. This was the room,
    // then the caller's `users.id`, then their `room_members` row, each waiting
    // on the last.
    const found = await findRoomForCaller(nanoid, clerkId);
    if (!found) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Room not found' },
      });
      return;
    }

    const { room, membership } = found;

    if (!room.is_live) {
      res.status(400).json({
        success: false,
        error: { code: 'ROOM_NOT_LIVE', message: 'This room is no longer live' },
      });
      return;
    }

    if (room.closed_at) {
      res.status(400).json({
        success: false,
        error: { code: 'ROOM_CLOSED', message: 'This room has been closed' },
      });
      return;
    }

    // Resolve db user ID (anonymous users are allowed if room is public).
    // A member's id arrived with the room; only a signed-in non-member still
    // has to be looked up, because the insert below needs an id to write.
    let dbUserId: string | null = membership?.user_id ?? null;
    if (clerkId && !dbUserId) {
      dbUserId = await resolveDbUserId(clerkId);
    }

    // College room scope enforcement: joining user must belong to the same college
    if (room.room_type === 'college') {
      // Find the owner's college membership
      const { data: ownerMembership } = await supabase
        .from('college_members')
        .select('college_id')
        .eq('user_id', room.owner_id)
        .maybeSingle();

      if (!ownerMembership) {
        res.status(403).json({
          success: false,
          error: { code: 'COLLEGE_NOT_CONFIGURED', message: 'This college room is not properly configured' },
        });
        return;
      }

      // Anonymous users cannot join college rooms
      if (!clerkId || !dbUserId) {
        res.status(403).json({
          success: false,
          error: { code: 'COLLEGE_ROOM', message: 'You must be signed in and verified at this college to join' },
        });
        return;
      }

      // Check if joining user is a member of the same college
      const { data: joiningMembership } = await supabase
        .from('college_members')
        .select('id')
        .eq('college_id', ownerMembership.college_id)
        .eq('user_id', dbUserId)
        .maybeSingle();

      if (!joiningMembership) {
        res.status(403).json({
          success: false,
          error: {
            code: 'COLLEGE_REQUIRED',
            message: 'This room is restricted to verified college members. Verify your college email to join.',
          },
        });
        return;
      }
    }

    // Check for banned status (only for authenticated users)
    if (dbUserId && clerkId) {
      const role = membership?.role ?? null;
      if (role === 'banned') {
        res.status(403).json({
          success: false,
          error: { code: 'BANNED', message: 'You have been banned from this room' },
        });
        return;
      }

      // If already a member in good standing, return the room data
      if (role && role !== 'banned') {
        res.json({
          success: true,
          data: {
            ...room,
            member_count: null, // Omitted on re-join for efficiency
            already_member: true,
          },
        });
        return;
      }
    }

    // For private rooms, require authentication to prevent invite burning and ban bypasses
    if (room.room_type === 'private' && (!clerkId || !dbUserId)) {
      res.status(401).json({
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'You must be signed in to join a private room' },
      });
      return;
    }

    // For private rooms, validate invite code
    if (room.room_type === 'private') {
      const inviteCode = req.query.code as string | undefined;

      if (!inviteCode) {
        res.status(403).json({
          success: false,
          error: { code: 'INVITE_REQUIRED', message: 'An invite code is required to join this private room' },
        });
        return;
      }

      // Validate the invite code
      const { data: invite, error: inviteError } = await supabase
        .from('room_invites')
        .select('*')
        .eq('code', inviteCode)
        .eq('room_id', room.id)
        .maybeSingle();

      if (inviteError || !invite) {
        res.status(403).json({
          success: false,
          error: { code: 'INVALID_INVITE', message: 'Invalid invite code' },
        });
        return;
      }

      if (invite.revoked) {
        res.status(403).json({
          success: false,
          error: { code: 'INVITE_REVOKED', message: 'This invite has been revoked' },
        });
        return;
      }

      if (new Date(invite.expires_at) < new Date()) {
        res.status(403).json({
          success: false,
          error: { code: 'INVITE_EXPIRED', message: 'This invite has expired' },
        });
        return;
      }

      if (invite.max_uses > 0 && invite.use_count >= invite.max_uses) {
        res.status(403).json({
          success: false,
          error: { code: 'INVITE_EXHAUSTED', message: 'This invite has reached its maximum uses' },
        });
        return;
      }

      // Atomic use_count increment with max_uses guard to prevent race conditions.
      // The WHERE clause ensures the update only succeeds if use_count is still
      // below max_uses, preventing TOCTOU races from concurrent requests.
      const { data: updatedInvite, error: incError } = await supabase
        .from('room_invites')
        .update({ use_count: invite.use_count + 1 })
        .eq('id', invite.id)
        .lt('use_count', invite.max_uses > 0 ? invite.max_uses : 2147483647)
        .select('id')
        .maybeSingle();

      if (incError || !updatedInvite) {
        // The WHERE guard rejected the update — another request beat us
        res.status(403).json({
          success: false,
          error: { code: 'INVITE_EXHAUSTED', message: 'This invite has reached its maximum uses' },
        });
        return;
      }
    }

    // Anonymous spectators — return room info without creating a member record
    if (!dbUserId) {
      res.json({
        success: true,
        data: {
          ...room,
          member_count: null,
          anonymous: true,
        },
      });
      return;
    }

    // Insert as spectator
    const { error: joinError } = await supabase.from('room_members').insert({
      room_id: room.id,
      user_id: dbUserId,
      role: 'spectator',
    });

    if (joinError) {
      // Unique constraint violation (race condition) — treat as success
      if (joinError.code === '23505') {
        invalidateCachedRoom(nanoid);
        res.json({
          success: true,
          data: {
            ...room,
            already_member: true,
          },
        });
        return;
      }

      logger.error('Failed to join room', { error: joinError.message, room_id: room.id });
      res.status(500).json({
        success: false,
        error: { code: 'JOIN_FAILED', message: 'Failed to join room' },
      });
      return;
    }

    invalidateCachedRoom(nanoid);
    // Record college leaderboard activity for joining a college room
    if (room.room_type === 'college') {
      try {
        const { data: membership } = await supabase
          .from('college_members')
          .select('college_id')
          .eq('user_id', dbUserId)
          .maybeSingle();

        if (membership?.college_id) {
          const { recordCollegeActivity } = await import('../services/discovery.js');
          await recordCollegeActivity(membership.college_id, dbUserId, 'room_join', 2);
        }
      } catch (collegeErr) {
        logger.debug('Could not record college activity for room join', { error: (collegeErr as Error).message });
      }
    }

    res.status(201).json({ success: true, data: room });
  } catch (err: unknown) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode) {
      res.status(e.statusCode).json({
        success: false,
        error: { code: e.code ?? 'ERROR', message: e.message ?? 'An error occurred' },
      });
      return;
    }
    next(err);
  }
});

// ─── POST /api/v1/rooms/:nanoid/leave ─────────────────────────
// Leave a room.

router.post('/:nanoid/leave', optionalAuth, async (req, res, next) => {
  try {
    const clerkId = getUserId(req as unknown as Record<string, unknown>);

    if (!clerkId) {
      // Anonymous users don't have a member record
      res.json({ success: true, data: { message: 'Ok' } });
      return;
    }

    const nanoid = req.params.nanoid as string;
    const found = await findRoomForCaller(nanoid, clerkId);
    if (!found) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Room not found' },
      });
      return;
    }

    const { room, membership } = found;

    // A member's own id came back with the room. Someone who is not in the room
    // still needs looking up, only to tell "not synced" apart from "not a
    // member" -- the delete below is a no-op either way.
    const dbUserId = membership?.user_id ?? (await resolveDbUserId(clerkId));
    if (!dbUserId) {
      res.status(404).json({
        success: false,
        error: { code: 'USER_NOT_FOUND', message: 'User not found in database' },
      });
      return;
    }

    // Prevent the owner from leaving their own room — it would make the room unmanageable
    if (membership?.role === 'owner') {
      res.status(403).json({
        success: false,
        error: { code: 'OWNER_CANNOT_LEAVE', message: 'Room owner cannot leave. Transfer ownership or close the room instead.' },
      });
      return;
    }

    const { error } = await supabase
      .from('room_members')
      .delete()
      .eq('room_id', room.id)
      .eq('user_id', dbUserId);

    if (error) {
      logger.error('Failed to leave room', { error: error.message, room_id: room.id });
      res.status(500).json({
        success: false,
        error: { code: 'LEAVE_FAILED', message: 'Failed to leave room' },
      });
      return;
    }

    invalidateCachedRoom(nanoid);
    res.json({ success: true, data: { message: 'Left room' } });
  } catch (err) {
    next(err);
  }
});

// ─── PATCH /api/v1/rooms/:nanoid/members/:userId ──────────────
// Change member role (owner only).

router.patch('/:nanoid/members/:userId', requireAuth, async (req, res, next) => {
  try {
    const clerkId = requireUserId(req as unknown as Record<string, unknown>);
    const nanoid = req.params.nanoid as string;
    const { room } = await verifyOwnership(nanoid, clerkId);

    const { role } = req.body ?? {};
    const validRoles = ['collaborator', 'spectator'];

    if (!role || !validRoles.includes(role)) {
      res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION',
          message: `Role must be one of: ${validRoles.join(', ')}`,
        },
      });
      return;
    }

    const targetUserId = req.params.userId as string;

    if (targetUserId === room.owner_id) {
      res.status(400).json({
        success: false,
        error: { code: 'CANNOT_CHANGE_OWNER_ROLE', message: 'Cannot change the room owner role' },
      });
      return;
    }

    const { data: updatedMembers, error } = await supabase
      .from('room_members')
      .update({ role })
      .eq('room_id', room.id)
      .eq('user_id', targetUserId)
      .neq('role', 'owner')
      .select('id');

    if (error) {
      logger.error('Failed to update member role', { error: error.message, room_id: room.id });
      res.status(500).json({
        success: false,
        error: { code: 'UPDATE_FAILED', message: 'Failed to update member role' },
      });
      return;
    }

    if (!updatedMembers || updatedMembers.length === 0) {
      res.status(404).json({
        success: false,
        error: { code: 'MEMBER_NOT_FOUND', message: 'Member not found in this room' },
      });
      return;
    }

    invalidateCachedRoomAccess(nanoid, targetUserId);
    invalidateCachedRoom(nanoid);
    res.json({ success: true, data: { message: 'Role updated' } });
  } catch (err: unknown) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode) {
      res.status(e.statusCode).json({
        success: false,
        error: { code: e.code ?? 'ERROR', message: e.message ?? 'An error occurred' },
      });
      return;
    }
    next(err);
  }
});

// ─── DELETE /api/v1/rooms/:nanoid/members/:userId ─────────────
// Kick a member (owner only). Deletes their membership record so they can re-enter later.

router.delete('/:nanoid/members/:userId', requireAuth, async (req, res, next) => {
  try {
    const clerkId = requireUserId(req as unknown as Record<string, unknown>);
    const nanoid = req.params.nanoid as string;
    const { room } = await verifyOwnership(nanoid, clerkId);

    const targetUserId = req.params.userId as string;

    // Don't allow kicking yourself (the owner)
    if (targetUserId === room.owner_id) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION', message: 'Cannot kick the room owner' },
      });
      return;
    }

    const { error } = await supabase
      .from('room_members')
      .delete()
      .eq('room_id', room.id)
      .eq('user_id', targetUserId)
      .neq('role', 'owner');

    if (error) {
      logger.error('Failed to kick member', { error: error.message, room_id: room.id });
      res.status(500).json({
        success: false,
        error: { code: 'KICK_FAILED', message: 'Failed to kick member' },
      });
      return;
    }

    // Invalidate local and shared caches
    invalidateCachedRoomAccess(nanoid, targetUserId);
    invalidateCachedRoom(nanoid);

    // Eject active WebSockets locally and broadcast across cluster instances via Redis Pub/Sub
    ejectUserFromRoomLocal(nanoid, targetUserId);
    await publishUserEjection(nanoid, targetUserId);

    res.json({ success: true, data: { message: 'Member kicked' } });
  } catch (err: unknown) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode) {
      res.status(e.statusCode).json({
        success: false,
        error: { code: e.code ?? 'ERROR', message: e.message ?? 'An error occurred' },
      });
      return;
    }
    next(err);
  }
});

// ─── POST /api/v1/rooms/:nanoid/members/:userId/ban ───────────
// Ban a member (owner only). Sets role to 'banned' and immediately ejects active connections.

router.post('/:nanoid/members/:userId/ban', requireAuth, async (req, res, next) => {
  try {
    const clerkId = requireUserId(req as unknown as Record<string, unknown>);
    const nanoid = req.params.nanoid as string;
    const { room } = await verifyOwnership(nanoid, clerkId);

    const targetUserId = req.params.userId as string;

    // Don't allow banning yourself (the owner)
    if (targetUserId === room.owner_id) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION', message: 'Cannot ban the room owner' },
      });
      return;
    }

    const { error } = await supabase
      .from('room_members')
      .upsert(
        {
          room_id: room.id,
          user_id: targetUserId,
          role: 'banned',
        },
        { onConflict: 'room_id,user_id' },
      );

    if (error) {
      logger.error('Failed to ban member', { error: error.message, room_id: room.id });
      res.status(500).json({
        success: false,
        error: { code: 'BAN_FAILED', message: 'Failed to ban member' },
      });
      return;
    }

    // Invalidate local and shared caches
    invalidateCachedRoomAccess(nanoid, targetUserId);
    invalidateCachedRoom(nanoid);

    // Eject active WebSockets locally and broadcast across cluster instances via Redis Pub/Sub
    ejectUserFromRoomLocal(nanoid, targetUserId);
    await publishUserEjection(nanoid, targetUserId);

    res.json({ success: true, data: { message: 'Member banned' } });
  } catch (err: unknown) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode) {
      res.status(e.statusCode).json({
        success: false,
        error: { code: e.code ?? 'ERROR', message: e.message ?? 'An error occurred' },
      });
      return;
    }
    next(err);
  }
});

// ─── POST /api/v1/rooms/:nanoid/members/:userId/unban ─────────
// Unban a member (owner only). Removes banned record so the user can re-join the room.

router.post('/:nanoid/members/:userId/unban', requireAuth, async (req, res, next) => {
  try {
    const clerkId = requireUserId(req as unknown as Record<string, unknown>);
    const nanoid = req.params.nanoid as string;
    const { room } = await verifyOwnership(nanoid, clerkId);

    const targetUserId = req.params.userId as string;

    const { error } = await supabase
      .from('room_members')
      .delete()
      .eq('room_id', room.id)
      .eq('user_id', targetUserId)
      .eq('role', 'banned');

    if (error) {
      logger.error('Failed to unban member', { error: error.message, room_id: room.id });
      res.status(500).json({
        success: false,
        error: { code: 'UNBAN_FAILED', message: 'Failed to unban member' },
      });
      return;
    }

    invalidateCachedRoomAccess(nanoid, targetUserId);
    invalidateCachedRoom(nanoid);

    res.json({ success: true, data: { message: 'Member unbanned' } });
  } catch (err: unknown) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode) {
      res.status(e.statusCode).json({
        success: false,
        error: { code: e.code ?? 'ERROR', message: e.message ?? 'An error occurred' },
      });
      return;
    }
    next(err);
  }
});

// ─── POST /api/v1/rooms/:nanoid/invites ───────────────────────
// Create an invite (owner only).

router.post('/:nanoid/invites', requireAuth, async (req, res, next) => {
  try {
    const clerkId = requireUserId(req as unknown as Record<string, unknown>);
    const nanoid = req.params.nanoid as string;
    const { room, dbUserId } = await verifyOwnership(nanoid, clerkId);

    const { expires_in_days, max_uses } = req.body ?? {};

    const inviteCode = generateNanoid(16);
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + (typeof expires_in_days === 'number' ? expires_in_days : 7));

    const { data: invite, error } = await supabase
      .from('room_invites')
      .insert({
        room_id: room.id,
        code: inviteCode,
        created_by: dbUserId,
        expires_at: expiresAt.toISOString(),
        max_uses: typeof max_uses === 'number' ? max_uses : 0,
        use_count: 0,
        revoked: false,
      })
      .select()
      .single();

    if (error) {
      logger.error('Failed to create invite', { error: error.message, room_id: room.id });
      res.status(500).json({
        success: false,
        error: { code: 'INVITE_CREATE_FAILED', message: 'Failed to create invite' },
      });
      return;
    }

    res.status(201).json({ success: true, data: invite });
  } catch (err: unknown) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode) {
      res.status(e.statusCode).json({
        success: false,
        error: { code: e.code ?? 'ERROR', message: e.message ?? 'An error occurred' },
      });
      return;
    }
    next(err);
  }
});

// ─── GET /api/v1/rooms/invites/:code ──────────────────────────
// Resolve an invite code.

router.get('/invites/:code', optionalAuth, async (req, res, next) => {
  try {
    const { code } = req.params;

    const { data: invite, error } = await supabase
      .from('room_invites')
      .select('*, rooms!inner(title, nanoid)')
      .eq('code', code)
      .maybeSingle();

    if (error || !invite) {
      res.status(404).json({
        success: false,
        error: { code: 'INVITE_NOT_FOUND', message: 'Invite not found' },
      });
      return;
    }

    if (invite.revoked) {
      res.status(403).json({
        success: false,
        error: { code: 'INVITE_REVOKED', message: 'This invite has been revoked' },
      });
      return;
    }

    if (new Date(invite.expires_at) < new Date()) {
      res.status(403).json({
        success: false,
        error: { code: 'INVITE_EXPIRED', message: 'This invite has expired' },
      });
      return;
    }

    if (invite.max_uses > 0 && invite.use_count >= invite.max_uses) {
      res.status(403).json({
        success: false,
        error: { code: 'INVITE_EXHAUSTED', message: 'This invite has reached its maximum uses' },
      });
      return;
    }

    // BUG-024 fix: GET endpoints must be idempotent — do NOT increment use_count.
    // The use_count is only incremented in POST /join where the invite is actually consumed.

    const roomsData = invite.rooms as { title: string; nanoid: string } | undefined;

    res.json({
      success: true,
      data: {
        room_id: invite.room_id,
        code: invite.code,
        room_title: roomsData?.title ?? null,
        room_nanoid: roomsData?.nanoid ?? null,
      },
    });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/v1/rooms/:nanoid/locks ──────────────────────────
// Get line locks for a room.

router.get('/:nanoid/locks', optionalAuth, async (req, res, next) => {
  try {
    const clerkId = getUserId(req as unknown as Record<string, unknown>);
    const nanoid = req.params.nanoid as string;
    const found = await findRoomForCaller(nanoid, clerkId);
    if (!found) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Room not found' },
      });
      return;
    }

    const { room, membership } = found;

    // Check if user is banned
    if (membership?.role === 'banned') {
      res.status(403).json({
        success: false,
        error: { code: 'BANNED', message: 'You have been banned from this room' },
      });
      return;
    }

    // Gate private and college rooms against unauthorized spectators
    if (room.room_type === 'private' || room.room_type === 'college') {
      if (!clerkId) {
        res.status(401).json({
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'Authentication required for this room' },
        });
        return;
      }

      if (!membership || !membership.role) {
        res.status(403).json({
          success: false,
          error: { code: 'FORBIDDEN', message: 'You must join this room before viewing line locks' },
        });
        return;
      }
    }

    const { data: locks, error } = await supabase
      .from('line_locks')
      .select('*, users!inner(id, username, display_name, avatar_url)')
      .eq('room_id', room.id)
      .order('start_line', { ascending: true });

    if (error) {
      logger.error('Failed to fetch locks', { error: error.message, room_id: room.id });
      res.status(500).json({
        success: false,
        error: { code: 'QUERY_FAILED', message: 'Failed to fetch locks' },
      });
      return;
    }

    res.json({ success: true, data: locks ?? [] });
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/v1/rooms/:nanoid/locks ─────────────────────────
// Create a line lock (owner only).

router.post('/:nanoid/locks', requireAuth, async (req, res, next) => {
  try {
    const clerkId = requireUserId(req as unknown as Record<string, unknown>);
    const nanoid = req.params.nanoid as string;
    const { room, dbUserId } = await verifyOwnership(nanoid, clerkId);

    const { start_line, end_line, lock_type, user_id } = req.body ?? {};

    if (typeof start_line !== 'number' || typeof end_line !== 'number') {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION', message: 'start_line and end_line are required numbers' },
      });
      return;
    }

    if (start_line > end_line) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION', message: 'start_line must be <= end_line' },
      });
      return;
    }

    const validLockTypes = ['hard', 'soft'];
    if (lock_type && !validLockTypes.includes(lock_type)) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION', message: `lock_type must be one of: ${validLockTypes.join(', ')}` },
      });
      return;
    }

    // Two ranges overlap when each starts at or before the other ends, so the
    // predicate is a conjunction. Expressing it as `.or(...)` matched a lock
    // satisfying *either* half — true for practically every row — so the
    // database returned the room's entire lock set and a JS pass narrowed it
    // afterwards. Pushing the real predicate down makes the returned rows the
    // conflicting ones.
    const { data: overlaps, error: overlapError } = await supabase
      .from('line_locks')
      .select('id, start_line, end_line')
      .eq('room_id', room.id)
      .lte('start_line', end_line)
      .gte('end_line', start_line);

    if (overlapError) {
      logger.error('Failed to check lock overlap', { error: overlapError.message, room_id: room.id });
      res.status(500).json({
        success: false,
        error: { code: 'OVERLAP_CHECK_FAILED', message: 'Failed to check lock overlap' },
      });
      return;
    }

    if ((overlaps ?? []).length > 0) {
      res.status(409).json({
        success: false,
        error: {
          code: 'LOCK_OVERLAP',
          message: 'Lock range overlaps with an existing lock',
          details: { conflicting_locks: overlaps },
        },
      });
      return;
    }

    // Default to the authenticated user's user_id if not specified.
    // If a user_id is supplied and differs from authenticated user, only room owner can assign locks to other members.
    let targetUserId = dbUserId;
    if (user_id && typeof user_id === 'string' && user_id !== dbUserId) {
      if (room.owner_id !== dbUserId) {
        res.status(403).json({
          success: false,
          error: { code: 'FORBIDDEN', message: 'Only room owner can create locks for other users' },
        });
        return;
      }

      const { data: targetMember } = await supabase
        .from('room_members')
        .select('id')
        .eq('room_id', room.id)
        .eq('user_id', user_id)
        .maybeSingle();

      if (!targetMember) {
        res.status(400).json({
          success: false,
          error: { code: 'VALIDATION', message: 'user_id must be a member of this room' },
        });
        return;
      }
      targetUserId = user_id;
    }

    const { data: lock, error } = await supabase
      .from('line_locks')
      .insert({
        room_id: room.id,
        user_id: targetUserId,
        start_line,
        end_line,
        lock_type: lock_type ?? 'soft',
      })
      .select()
      .single();

    if (error) {
      logger.error('Failed to create lock', { error: error.message, room_id: room.id });
      res.status(500).json({
        success: false,
        error: { code: 'LOCK_CREATE_FAILED', message: 'Failed to create lock' },
      });
      return;
    }

    res.status(201).json({ success: true, data: lock });
  } catch (err: unknown) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode) {
      res.status(e.statusCode).json({
        success: false,
        error: { code: e.code ?? 'ERROR', message: e.message ?? 'An error occurred' },
      });
      return;
    }
    next(err);
  }
});

// ─── DELETE /api/v1/rooms/:nanoid/locks/:lockId ───────────────
// Delete a line lock (owner only).

router.delete('/:nanoid/locks/:lockId', requireAuth, async (req, res, next) => {
  try {
    const clerkId = requireUserId(req as unknown as Record<string, unknown>);
    const nanoid = req.params.nanoid as string;
    const { room } = await verifyOwnership(nanoid, clerkId);

    const lockId = req.params.lockId as string;

    const { error } = await supabase
      .from('line_locks')
      .delete()
      .eq('id', lockId)
      .eq('room_id', room.id);

    if (error) {
      logger.error('Failed to delete lock', { error: error.message, room_id: room.id, lock_id: lockId });
      res.status(500).json({
        success: false,
        error: { code: 'LOCK_DELETE_FAILED', message: 'Failed to delete lock' },
      });
      return;
    }

    res.json({ success: true, data: { message: 'Lock deleted' } });
  } catch (err: unknown) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode) {
      res.status(e.statusCode).json({
        success: false,
        error: { code: e.code ?? 'ERROR', message: e.message ?? 'An error occurred' },
      });
      return;
    }
    next(err);
  }
});

// ─── GET /api/v1/rooms/:nanoid/messages ──────────────────────
// Get chat message history for a room.

router.get('/:nanoid/messages', optionalAuth, async (req, res, next) => {
  try {
    const clerkId = getUserId(req as unknown as Record<string, unknown>);
    const nanoid = req.params.nanoid as string;
    const found = await findRoomForCaller(nanoid, clerkId);
    if (!found) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Room not found' },
      });
      return;
    }

    const { room, membership } = found;

    // Check if user is banned
    if (membership?.role === 'banned') {
      res.status(403).json({
        success: false,
        error: { code: 'BANNED', message: 'You have been banned from this room' },
      });
      return;
    }

    // Gate private and college rooms
    if (room.room_type === 'private' || room.room_type === 'college') {
      if (!clerkId) {
        res.status(401).json({
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'Authentication required for this room' },
        });
        return;
      }

      if (!membership || !membership.role) {
        res.status(403).json({
          success: false,
          error: { code: 'FORBIDDEN', message: 'You must join this room before viewing chat messages' },
        });
        return;
      }
    }

    const limit = Math.min(parseInt(req.query.limit as string) || 50, 100);
    const offset = parseInt(req.query.offset as string) || 0;

    const { data: messages, error } = await supabase
      .from('messages')
      .select(`
        id, room_id, content, created_at, user_id,
        users!inner(id, username, display_name, avatar_url),
        message_reactions(id, emoji, user_id)
      `)
      .eq('room_id', room.id)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) {
      logger.error('Failed to fetch messages', { error: error.message, room_id: room.id });
      res.status(500).json({
        success: false,
        error: { code: 'QUERY_FAILED', message: 'Failed to fetch messages' },
      });
      return;
    }

    // Map to clean format
    const data = (messages ?? []).reverse().map((m: Record<string, unknown>) => ({
      id: m.id,
      room_id: m.room_id,
      content: m.content,
      created_at: m.created_at,
      user_id: m.user_id,
      username: (m.users as Record<string, unknown> ?? {}).display_name
        ?? (m.users as Record<string, unknown> ?? {}).username
        ?? 'User',
      avatar_url: (m.users as Record<string, unknown> ?? {}).avatar_url ?? '',
      reactions: m.message_reactions ?? [],
    }));

    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

export default router;
