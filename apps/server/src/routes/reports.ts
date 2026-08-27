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

async function findRoomByNanoid(nanoid: string) {
  const { data } = await supabase
    .from('rooms')
    .select('id, nanoid, title, owner_id')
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

/**
 * Check if user is room owner or a room member with owner/collaborator role.
 * Professors (admin users) also allowed.
 */
async function canViewReport(roomId: string, clerkId: string): Promise<boolean> {
  const dbUserId = await resolveDbUserId(clerkId);
  if (!dbUserId) return false;

  // Owner check
  const { data: room } = await supabase
    .from('rooms')
    .select('owner_id')
    .eq('id', roomId)
    .single();

  if (room?.owner_id === dbUserId) return true;

  // Member role check (collaborator+)
  const { data: member } = await supabase
    .from('room_members')
    .select('role')
    .eq('room_id', roomId)
    .eq('user_id', dbUserId)
    .maybeSingle();

  return member?.role === 'owner' || member?.role === 'collaborator';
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

    const room = await findRoomByNanoid(nanoid);
    if (!room) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Room not found' } });
      return;
    }

    // Access control — owner/collaborator only
    const hasAccess = await canViewReport(room.id, clerkId);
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