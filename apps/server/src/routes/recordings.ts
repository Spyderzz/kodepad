/**
 * Recording Routes — Session Recording & Replay
 *
 * GET    /api/v1/rooms/:nanoid/recording/segments  — Get segments for timeline
 * GET    /api/v1/rooms/:nanoid/recording/meta       — Get recording metadata
 * POST   /api/v1/rooms/:nanoid/recording/finalize   — Finalize on room close
 */
import { Router } from 'express';
import { requireAuth, optionalAuth } from '../middleware/auth.js';
import { supabase } from '../services/supabase.js';
import {
  getSegments,
  attachPlaybackUrls,
  getRecordingMeta,
  finalizeRecording,
} from '../services/recording.js';

const router = Router();

// ─── Helpers ───────────────────────────────────────────────────

async function findRoomByNanoid(nanoid: string) {
  const { data } = await supabase
    .from('rooms')
    .select('id, owner_id, room_type')
    .eq('nanoid', nanoid)
    .maybeSingle();
  return data;
}

async function resolveDbUserId(clerkId: string): Promise<string | null> {
  const { data } = await supabase
    .from('users')
    .select('id')
    .eq('clerk_id', clerkId)
    .single();
  return data?.id ?? null;
}

async function getMemberRole(roomId: string, dbUserId: string): Promise<string | null> {
  const { data } = await supabase
    .from('room_members')
    .select('role')
    .eq('room_id', roomId)
    .eq('user_id', dbUserId)
    .maybeSingle();
  return data?.role ?? null;
}

// ─── GET /api/v1/rooms/:nanoid/recording/segments ────────────
// Get recording segments for timeline scrubbing.
// Query: from_ts (ms epoch), to_ts (ms epoch), limit, offset

router.get('/:nanoid/recording/segments', optionalAuth, async (req, res, next) => {
  try {
    const nanoid = req.params.nanoid as string;
    const room = await findRoomByNanoid(nanoid);
    if (!room) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Room not found' } });
      return;
    }

    // Check access: room member, or a room type that is publicly replayable.
    // Published showcases (room_type 'showcase') are public tutorials and their
    // replays must be viewable anonymously, same as 'public' rooms.
    const reqAny = req as unknown as Record<string, unknown>;
    const clerkId = (reqAny.user as { sub?: string })?.sub ?? null;
    // The same fact decides two things: whether an unauthenticated caller gets in,
    // and whether the URLs handed back may be shared between callers at a CDN edge.
    // Reading it once keeps those two answers from ever disagreeing.
    const isPublic = room.room_type === 'public' || room.room_type === 'showcase';
    let hasAccess = isPublic;

    if (!hasAccess && clerkId) {
      const dbUserId = await resolveDbUserId(clerkId);
      if (dbUserId) {
        const role = await getMemberRole(room.id, dbUserId);
        hasAccess = role !== null && role !== 'banned';
      }
    }

    if (!hasAccess) {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'No access to recording' } });
      return;
    }

    const fromTs = req.query.from_ts ? parseInt(req.query.from_ts as string) : undefined;
    const toTs = req.query.to_ts ? parseInt(req.query.to_ts as string) : undefined;
    const limit = Math.min(parseInt(req.query.limit as string) || 100, 200);
    const offset = parseInt(req.query.offset as string) || 0;

    const segments = await getSegments(room.id, fromTs, toTs, limit, offset);

    // The access check above is the one gate on these bytes, so the segments can
    // carry their own signed URLs out and the browser can fetch them from Spaces
    // directly instead of streaming each one back through the proxy.
    res.json({ success: true, data: await attachPlaybackUrls(segments, { cacheable: isPublic }) });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/v1/rooms/:nanoid/recording/meta ────────────────
// Get recording metadata (duration, segment count, total updates)

router.get('/:nanoid/recording/meta', optionalAuth, async (req, res, next) => {
  try {
    const nanoid = req.params.nanoid as string;
    const room = await findRoomByNanoid(nanoid);
    if (!room) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Room not found' } });
      return;
    }

    // Same access check as segments — published showcases replay anonymously.
    const reqAny = req as unknown as Record<string, unknown>;
    const clerkId = (reqAny.user as { sub?: string })?.sub ?? null;
    let hasAccess = room.room_type === 'public' || room.room_type === 'showcase';
    if (!hasAccess && clerkId) {
      const dbUserId = await resolveDbUserId(clerkId);
      if (dbUserId) {
        const role = await getMemberRole(room.id, dbUserId);
        hasAccess = role !== null && role !== 'banned';
      }
    }
    if (!hasAccess) {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'No access to recording' } });
      return;
    }

    const meta = await getRecordingMeta(room.id);
    res.json({ success: true, data: meta });
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/v1/rooms/:nanoid/recording/finalize ──────────
// Finalize recording on room close (owner only)

router.post('/:nanoid/recording/finalize', requireAuth, async (req, res, next) => {
  try {
    const reqAny = req as unknown as Record<string, unknown>;
    const clerkId = (reqAny.user as { sub?: string })?.sub;
    const nanoid = req.params.nanoid as string;

    if (!clerkId) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Auth required' } });
      return;
    }

    const room = await findRoomByNanoid(nanoid);
    if (!room) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Room not found' } });
      return;
    }

    const dbUserId = await resolveDbUserId(clerkId);
    if (!dbUserId) {
      res.status(400).json({ success: false, error: { code: 'USER_NOT_SYNCED', message: 'Account not synced' } });
      return;
    }

    // Only owner can finalize
    if (room.owner_id !== dbUserId) {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Only room owner can finalize recording' } });
      return;
    }

    await finalizeRecording(room.id);
    res.json({ success: true, data: { message: 'Recording finalized' } });
  } catch (err) {
    next(err);
  }
});

export default router;
