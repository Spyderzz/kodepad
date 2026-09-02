import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { supabase } from '../services/supabase.js';
import { cascadeDeleteUser } from '../services/users.js';
import { logger } from '../lib/logger.js';

const router = Router();

/**
 * GET /api/v1/auth/me
 * Return current user profile from Supabase.
 * Requires authentication — JWT must be valid.
 */
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const reqAny = req as unknown as Record<string, unknown>;
    const userClaims = reqAny.user as { sub: string; email: string };

    // Fetch user from Supabase by clerk_id
    const { data: user, error } = await supabase
      .from('users')
      .select('id, clerk_id, email, username, display_name, avatar_url, created_at, deleted_at')
      .eq('clerk_id', userClaims.sub)
      .single();

    if (error || !user) {
      // User not yet synced via webhook — return basic info from Clerk claims
      res.json({
        success: true,
        data: {
          id: null,
          clerk_id: userClaims.sub,
          email: userClaims.email,
          username: null,
          display_name: null,
          avatar_url: null,
          synced: false,
        },
      });
      return;
    }

    if (user.deleted_at) {
      res.status(410).json({
        success: false,
        error: { code: 'ACCOUNT_DELETED', message: 'This account has been deleted' },
      });
      return;
    }

    res.json({
      success: true,
      data: {
        id: user.id,
        clerk_id: user.clerk_id,
        email: user.email,
        username: user.username,
        display_name: user.display_name,
        avatar_url: user.avatar_url,
        created_at: user.created_at,
        synced: true,
      },
    });
  } catch (err) {
    logger.error('Error fetching user profile', { error: (err as Error).message });
    next(err);
  }
});

/**
 * PATCH /api/v1/auth/me
 * Update current user's display fields (display_name, username, avatar_url).
 * The richer profile fields (bio, skills, urls, slug) live on
 * PATCH /api/v1/profile/me in profiles.ts.
 */
router.patch('/me', requireAuth, async (req, res, next) => {
  try {
    const reqAny = req as unknown as Record<string, unknown>;
    const userClaims = reqAny.user as { sub: string };
    const { display_name, username, avatar_url } = req.body ?? {};

    const updates: Record<string, string | null> = {};

    // Validate and sanitize display_name
    if (display_name !== undefined) {
      if (display_name !== null && typeof display_name !== 'string') {
        res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'display_name must be a string or null' } });
        return;
      }
      if (typeof display_name === 'string' && (display_name.length < 1 || display_name.length > 100)) {
        res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'display_name must be 1-100 characters' } });
        return;
      }
      updates.display_name = typeof display_name === 'string' ? display_name.trim() : null;
    }

    // Validate and sanitize username
    if (username !== undefined) {
      if (username !== null && typeof username !== 'string') {
        res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'username must be a string or null' } });
        return;
      }
      if (typeof username === 'string') {
        if (username.length < 3 || username.length > 40) {
          res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'username must be 3-40 characters' } });
          return;
        }
        if (!/^[a-zA-Z0-9_-]+$/.test(username)) {
          res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'username may only contain letters, numbers, hyphens, and underscores' } });
          return;
        }
      }
      updates.username = typeof username === 'string' ? username.trim() : null;
    }

    // Validate avatar_url — must be a valid https URL or null
    if (avatar_url !== undefined) {
      if (avatar_url !== null && typeof avatar_url !== 'string') {
        res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'avatar_url must be a string or null' } });
        return;
      }
      if (typeof avatar_url === 'string') {
        try {
          const parsed = new URL(avatar_url);
          // Only https is accepted: http would trigger mixed-content warnings on
          // TLS-served pages and could be used as a tracking/SSRF surface.
          if (parsed.protocol !== 'https:') {
            throw new Error('Invalid protocol');
          }
        } catch {
          res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'avatar_url must be a valid HTTPS URL' } });
          return;
        }
        if (avatar_url.length > 2048) {
          res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'avatar_url must be at most 2048 characters' } });
          return;
        }
      }
      updates.avatar_url = avatar_url;
    }

    if (Object.keys(updates).length === 0) {
      res.status(400).json({
        success: false,
        error: { code: 'NO_FIELDS', message: 'No fields to update' },
      });
      return;
    }

    const { data, error } = await supabase
      .from('users')
      .update(updates)
      .eq('clerk_id', userClaims.sub)
      .select('id, clerk_id, email, username, display_name, avatar_url')
      .single();

    if (error) {
      logger.error('Failed to update profile', { error: error.message });
      res.status(500).json({
        success: false,
        error: { code: 'UPDATE_FAILED', message: 'Failed to update profile' },
      });
      return;
    }

    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

/**
 * DELETE /api/v1/auth/me
 * Soft-delete current user's account and return a data export.
 */
router.delete('/me', requireAuth, async (req, res, next) => {
  try {
    const reqAny = req as unknown as Record<string, unknown>;
    const userClaims = reqAny.user as { sub: string };

    // Fetch user data for export before deletion
    const { data: user, error: fetchError } = await supabase
      .from('users')
      .select('*')
      .eq('clerk_id', userClaims.sub)
      .single();

    if (fetchError) {
      logger.error('Failed to fetch user for export', { error: fetchError.message });
      res.status(500).json({
        success: false,
        error: { code: 'EXPORT_FAILED', message: 'Failed to fetch user data for export' },
      });
      return;
    }

    if (!user) {
      res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'User not found' },
      });
      return;
    }

    // Fetch owned rooms
    const { data: rooms } = await supabase
      .from('rooms')
      .select('id, nanoid, title, created_at')
      .eq('owner_id', user.id);

    // Soft-delete the user
    const { error: deleteError } = await supabase
      .from('users')
      .update({ deleted_at: new Date().toISOString() })
      .eq('clerk_id', userClaims.sub);

    if (deleteError) {
      logger.error('Failed to soft-delete user', { error: deleteError.message });
      res.status(500).json({
        success: false,
        error: { code: 'DELETE_FAILED', message: 'Failed to delete account' },
      });
      return;
    }

    // Cascade cleanup: close owned rooms, revoke invites, remove memberships, clear locks
    try {
      if (rooms && rooms.length > 0) {
        const roomIds = rooms.map((r: { id: string }) => r.id);
        // Close all owned rooms
        await supabase.from('rooms').update({ is_live: false, closed_at: new Date().toISOString() }).in('id', roomIds);
        // Revoke all active invites for owned rooms
        await supabase.from('room_invites').update({ revoked: true }).in('room_id', roomIds);
      }
      // Remove the user from all room_members (they can't act on memberships anymore)
      await supabase.from('room_members').delete().eq('user_id', user.id);
    } catch (cleanupErr) {
      logger.error('Soft-delete cascade cleanup failed (non-fatal)', { error: (cleanupErr as Error).message, user_id: user.id });
    }

    // Return data export
    res.json({
      success: true,
      data: {
        exported_at: new Date().toISOString(),
        user: {
          id: user.id,
          email: user.email,
          username: user.username,
          display_name: user.display_name,
          created_at: user.created_at,
        },
        rooms: rooms ?? [],
        message: 'Account deleted. Your data export is above.',
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
