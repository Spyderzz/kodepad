import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { supabase } from '../services/supabase.js';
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
 * PATCH /api/v1/profile/me
 * Update current user's profile fields.
 */
router.patch('/me', requireAuth, async (req, res, next) => {
  try {
    const reqAny = req as unknown as Record<string, unknown>;
    const userClaims = reqAny.user as { sub: string };
    const { display_name, username, avatar_url } = req.body ?? {};

    const updates: Record<string, string | null> = {};
    if (display_name !== undefined) updates.display_name = display_name;
    if (username !== undefined) updates.username = username;
    if (avatar_url !== undefined) updates.avatar_url = avatar_url;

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
