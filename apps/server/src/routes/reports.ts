/**
 * Report Routes — AI Transparency Reports
 *
 * GET /api/v1/rooms/:nanoid/ai-report           — AI report data (JSON, owner)
 * GET /api/v1/rooms/:nanoid/ai-report?format=pdf — Download AI report as PDF (owner)
 */
import { Router } from 'express';
import { requireAuth, optionalAuth } from '../middleware/auth.js';
import { supabase } from '../services/supabase.js';
import { logger } from '../lib/logger.js';
import { getSessionReport, generateAiReportPdf } from '../services/aiUsage.js';

const router = Router();

// ─── Helpers ────────────────────────────────────────────────────────

/**
 * A room plus the calling user's own `room_members` row, in one query.
 *
 * `room_members` is a left embed, so a room the caller has never joined still
 * comes back; the nested `users!inner` is what a Clerk sub can be matched
 * against, since `room_members` stores a Supabase `users.id`. The array holds
 * the caller's own row and nothing else.
 */
const ROOM_WITH_CALLER = 'id, nanoid, title, owner_id, room_members(role, user_id, users!inner(clerk_id))';

/** The caller's membership, as `ROOM_WITH_CALLER` embeds it. */
interface CallerMembership {
  role: string;
  user_id: string;
}

interface ReportRoom {
  id: string;
  nanoid: string;
  title: string;
  owner_id: string;
}

/**
 * Fetch a room by nanoid together with the caller's membership in it.
 *
 * One report request used to read `rooms` twice and `users` and `room_members`
 * once each, in four sequential round trips: the room by nanoid, then -- inside
 * the access check -- the caller's id, the *same* room again for its `owner_id`,
 * and finally the membership row. This asks for all of it at once.
 */
async function findRoomForCaller(
  nanoid: string,
  clerkId: string,
): Promise<{ room: ReportRoom; membership: CallerMembership | null } | null> {
  const { data } = await supabase
    .from('rooms')
    .select(ROOM_WITH_CALLER)
    .eq('nanoid', nanoid)
    .eq('room_members.users.clerk_id', clerkId)
    .maybeSingle();

  if (!data) return null;

  const { room_members: members, ...room } = data as unknown as ReportRoom & {
    room_members?: CallerMembership[] | null;
  };

  return { room: room as ReportRoom, membership: members?.[0] ?? null };
}

async function resolveDbUserId(clerkId: string): Promise<string | null> {
  const { data } = await supabase
    .from('users')
    .select('id')
    .eq('clerk_id', clerkId)
    .single();
  return data?.id ?? null;
}

/**
 * Check if user is room owner or a room member with owner/collaborator role.
 *
 * The membership came back with the room, so the common case decides here
 * without touching the database again. A caller with no membership row can
 * still be the owner -- owning a room and being listed in it are separate
 * facts -- and that is the one case that pays for a second query.
 */
async function canViewReport(
  room: ReportRoom,
  membership: CallerMembership | null,
  clerkId: string,
): Promise<boolean> {
  if (membership) {
    if (membership.user_id === room.owner_id) return true;
    return membership.role === 'owner' || membership.role === 'collaborator';
  }

  const dbUserId = await resolveDbUserId(clerkId);
  return dbUserId !== null && dbUserId === room.owner_id;
}

// ─── GET /api/v1/rooms/:nanoid/ai-report ────────────────────────────
/**
 * Get AI usage report for a room.
 * Query: format=json (default) | pdf, from_ts, to_ts
 */
router.get('/:nanoid/ai-report', requireAuth, async (req, res, next) => {
  try {
    const nanoid = req.params.nanoid as string;
    const reqUser = (req as { user?: { sub?: string } }).user;
    const clerkId = reqUser?.sub;

    if (!clerkId) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Auth required' } });
      return;
    }

    const found = await findRoomForCaller(nanoid, clerkId);
    if (!found) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Room not found' } });
      return;
    }

    const { room, membership } = found;

    // Access control — owner/collaborator only
    const hasAccess = await canViewReport(room, membership, clerkId);
    if (!hasAccess) {
      res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'Only room owner or collaborators can view AI reports' },
      });
      return;
    }

    const fromTs = req.query.from_ts ? parseInt(req.query.from_ts as string) : undefined;
    const toTs = req.query.to_ts ? parseInt(req.query.to_ts as string) : undefined;
    const format = (req.query.format as string) ?? 'json';

    const report = await getSessionReport(room.id, fromTs, toTs);
    if (!report) {
      res.status(404).json({ success: false, error: { code: 'NO_DATA', message: 'No AI usage data for this room' } });
      return;
    }

    // JSON format
    if (format !== 'pdf') {
      res.json({ success: true, data: report });
      return;
    }

    // PDF format
    try {
      const pdf = await generateAiReportPdf(report);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="ai-report-${nanoid}.pdf"`);
      res.send(Buffer.from(pdf));
    } catch (pdfErr) {
      logger.error('PDF generation failed', { error: (pdfErr as Error).message });
      res.status(500).json({ success: false, error: { code: 'PDF_FAILED', message: 'Failed to generate PDF' } });
    }
  } catch (err) {
    next(err);
  }
});

export default router;