import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

/**
 * GET /api/v1/auth/me
 * Return current user profile from DB.
 */
router.get('/me', requireAuth, (req, res) => {
  // TODO: Fetch user from Supabase by clerk_id
  // const clerkId = req.user?.sub;
  res.json({
    success: true,
    data: {
      id: null,
      message: 'Auth endpoint — not yet implemented',
    },
  });
});

/**
 * PATCH /api/v1/profile/me
 * Update current user's profile.
 */
router.patch('/me', requireAuth, (_req, res) => {
  // TODO: Update user in Supabase
  res.json({
    success: true,
    data: { message: 'Profile update endpoint — not yet implemented' },
  });
});

/**
 * DELETE /api/v1/auth/me
 * Soft-delete current user's account.
 */
router.delete('/me', requireAuth, (_req, res) => {
  // TODO: Soft-delete in Supabase + return data export
  res.json({
    success: true,
    data: { message: 'Account deletion endpoint — not yet implemented' },
  });
});

export default router;
