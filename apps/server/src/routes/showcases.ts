/**
 * Showcase Routes — Published recordings as tutorials.
 *
 * POST   /api/v1/rooms/:nanoid/showcase         — Create showcase (owner)
 * PATCH  /api/v1/showcases/:slug                — Update/publish showcase (owner)
 * GET    /api/v1/showcases/:slug                — Get showcase + annotations (public)
 * POST   /api/v1/showcases/:slug/annotations    — Add annotation (owner)
 * DELETE /api/v1/showcases/:slug/annotations/:id — Delete annotation (owner)
 */
import { Router } from 'express';
import { requireAuth, optionalAuth } from '../middleware/auth.js';
import { supabase } from '../services/supabase.js';
import * as showcaseService from '../services/showcase.js';

const router = Router();

// ─── Helpers ────────────────────────────────────────────────────────

async function resolveDbUserId(clerkId: string): Promise<string | null> {
  const { data } = await supabase
    .from('users')
    .select('id')
    .eq('clerk_id', clerkId)
    .single();
  return data?.id ?? null;
}

// ─── POST /api/v1/rooms/:nanoid/showcase ───────────────────────────
/**
 * Create a showcase from a room recording.
 * Owner only.
 */
router.post(
  '/rooms/:nanoid/showcase',
  requireAuth,
  async (req, res, next) => {
    try {
      const reqAny = req as unknown as Record<string, unknown>;
      const clerkId = (reqAny.user as { sub?: string })?.sub;

      const dbUserId = await resolveDbUserId(clerkId ?? '');
      if (!clerkId) {
        res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required' } });
        return;
      }
      if (!dbUserId) {
        res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found' } });
        return;
      }

      const nanoid = req.params.nanoid as string;

      // Find room
      const { data: room } = await supabase
        .from('rooms')
        .select('id, owner_id')
        .eq('nanoid', nanoid)
        .maybeSingle();

      if (!room) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Room not found' } });
        return;
      }

      if (room.owner_id !== dbUserId) {
        res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Only room owner can create showcase' } });
        return;
      }

      const result = await showcaseService.createShowcase(room.id, dbUserId, req.body);
      if (!result.success) {
        res.status(400).json({ success: false, error: { code: 'CREATE_FAILED', message: result.message } });
        return;
      }

      res.status(201).json({ success: true, data: result.showcase, message: result.message });
    } catch (err) {
      next(err);
    }
  },
);

// ─── PATCH /api/v1/showcases/:slug ─────────────────────────────────
/**
 * Update showcase (title, description, publish/unpublish).
 * Owner only.
 */
router.patch(
  '/showcases/:slug',
  requireAuth,
  async (req, res, next) => {
    try {
      const reqAny = req as unknown as Record<string, unknown>;
      const clerkId = (reqAny.user as { sub?: string })?.sub;

      const dbUserId = await resolveDbUserId(clerkId ?? '');
      if (!clerkId) {
        res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required' } });
        return;
      }
      if (!dbUserId) {
        res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found' } });
        return;
      }

      const slug = req.params.slug as string;
      const { title, description, is_published } = req.body as {
        title?: string;
        description?: string;
        is_published?: boolean;
      };

      // Verify ownership via slug
      const { data: showcase } = await supabase
        .from('showcases')
        .select('id, created_by')
        .eq('slug', slug)
        .maybeSingle();

      if (!showcase) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Showcase not found' } });
        return;
      }

      if (showcase.created_by !== dbUserId) {
        res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Only creator can update showcase' } });
        return;
      }

      const result = await showcaseService.updateShowcase(showcase.id, dbUserId, {
        title,
        description,
        is_published,
      });

      if (!result.success) {
        res.status(400).json({ success: false, error: { code: 'UPDATE_FAILED', message: result.message } });
        return;
      }

      res.json({ success: true, data: { message: result.message } });
    } catch (err) {
      next(err);
    }
  },
);

// ─── GET /api/v1/showcases/:slug ───────────────────────────────────
/**
 * Get showcase with annotations.
 * Public if published; owner can view unpublished.
 */
router.get(
  '/showcases/:slug',
  optionalAuth,
  async (req, res, next) => {
    try {
      const slug = req.params.slug as string;
      const reqAny = req as unknown as Record<string, unknown>;
      const clerkId = (reqAny.user as { sub?: string })?.sub;
      const viewerId = (clerkId ? await resolveDbUserId(clerkId) : undefined) ?? undefined;

      const showcase = await showcaseService.getShowcaseBySlug(slug, viewerId);
      if (!showcase) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Showcase not found' } });
        return;
      }

      res.json({ success: true, data: showcase });
    } catch (err) {
      next(err);
    }
  },
);

// ─── POST /api/v1/showcases/:slug/annotations ──────────────────────
/**
 * Add an annotation to a showcase.
 * Owner only.
 */
router.post(
  '/showcases/:slug/annotations',
  requireAuth,
  async (req, res, next) => {
    try {
      const reqAny = req as unknown as Record<string, unknown>;
      const clerkId = (reqAny.user as { sub?: string })?.sub;
      const dbUserId = await resolveDbUserId(clerkId ?? '');
      if (!clerkId) {
        res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required' } });
        return;
      }

      if (!dbUserId) {
        res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found' } });
        return;
      }

      const slug = req.params.slug as string;
      const { segment_index, timestamp_offset_ms, label, markdown } = req.body as {
        segment_index: number;
        timestamp_offset_ms: number;
        label: string;
        markdown?: string;
      };

      // Resolve showcase ID from slug + verify ownership
      const { data: showcase } = await supabase
        .from('showcases')
        .select('id, created_by')
        .eq('slug', slug)
        .maybeSingle();

      if (!showcase) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Showcase not found' } });
        return;
      }

      if (showcase.created_by !== dbUserId) {
        res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Only creator can add annotations' } });
        return;
      }

      const result = await showcaseService.addAnnotation(showcase.id, dbUserId, {
        segment_index,
        timestamp_offset_ms,
        label,
        markdown,
      });

      if (!result.success) {
        res.status(400).json({ success: false, error: { code: 'CREATE_FAILED', message: result.message } });
        return;
      }

      res.status(201).json({ success: true, data: result.annotation, message: result.message });
    } catch (err) {
      next(err);
    }
  },
);

// ─── DELETE /api/v1/showcases/:slug/annotations/:id ────────────────
/**
 * Delete an annotation.
 * Owner only.
 */
router.delete(
  '/showcases/:slug/annotations/:id',
  requireAuth,
  async (req, res, next) => {
    try {
      const reqAny = req as unknown as Record<string, unknown>;
      const clerkId = (reqAny.user as { sub?: string })?.sub;
      const dbUserId = await resolveDbUserId(clerkId ?? '');
      if (!clerkId) {
        res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required' } });
        return;
      }
      const annotationId = req.params.id as string;

      if (!dbUserId) {
        res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found' } });
        return;
      }

      const result = await showcaseService.deleteAnnotation(annotationId, dbUserId);
      if (!result.success) {
        const code = result.message === 'Not authorized' ? 'FORBIDDEN' : 'DELETE_FAILED';
        res.status(code === 'FORBIDDEN' ? 403 : 400).json({ success: false, error: { code, message: result.message } });
        return;
      }

      res.json({ success: true, data: { message: result.message } });
    } catch (err) {
      next(err);
    }
  },
);

export default router;