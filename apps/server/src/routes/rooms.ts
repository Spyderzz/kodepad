import { Router } from 'express';
import { requireAuth, optionalAuth } from '../middleware/auth.js';

const router = Router();

/**
 * POST /api/v1/rooms
 * Create a new room.
 */
router.post('/', requireAuth, (req, res) => {
  // TODO: Validate + create room in Supabase
  res.json({
    success: true,
    data: { message: 'Room creation endpoint — not yet implemented' },
  });
});

/**
 * GET /api/v1/rooms
 * List public rooms.
 */
router.get('/', optionalAuth, (req, res) => {
  // TODO: Query Supabase for public/live rooms
  res.json({
    success: true,
    data: [],
  });
});

/**
 * GET /api/v1/rooms/:nanoid
 * Get room details by nanoid.
 */
router.get('/:nanoid', optionalAuth, (req, res) => {
  // TODO: Fetch room by nanoid from Supabase
  res.json({
    success: true,
    data: { message: `Room ${req.params.nanoid} — not yet implemented` },
  });
});

/**
 * PATCH /api/v1/rooms/:nanoid
 * Update room settings (owner only).
 */
router.patch('/:nanoid', requireAuth, (req, res) => {
  // TODO: Validate ownership + update
  res.json({
    success: true,
    data: { message: `Room ${req.params.nanoid} update — not yet implemented` },
  });
});

/**
 * DELETE /api/v1/rooms/:nanoid
 * Soft-delete a room (owner only).
 */
router.delete('/:nanoid', requireAuth, (req, res) => {
  // TODO: Validate ownership + soft-delete
  res.json({
    success: true,
    data: { message: `Room ${req.params.nanoid} deletion — not yet implemented` },
  });
});

/**
 * POST /api/v1/rooms/:nanoid/close
 * Close a room and save final snapshot (owner only).
 */
router.post('/:nanoid/close', requireAuth, (req, res) => {
  // TODO: Validate ownership + save Yjs snapshot + close
  res.json({
    success: true,
    data: { message: `Room ${req.params.nanoid} close — not yet implemented` },
  });
});

/**
 * POST /api/v1/rooms/:nanoid/join
 * Join a room.
 */
router.post('/:nanoid/join', optionalAuth, (req, res) => {
  // TODO: Validate room exists, check bans, handle invites for private rooms
  res.json({
    success: true,
    data: { message: `Join room ${req.params.nanoid} — not yet implemented` },
  });
});

/**
 * POST /api/v1/rooms/:nanoid/leave
 * Leave a room.
 */
router.post('/:nanoid/leave', optionalAuth, (req, res) => {
  // TODO: Remove user from room_members
  res.json({
    success: true,
    data: { message: `Leave room ${req.params.nanoid} — not yet implemented` },
  });
});

/**
 * PATCH /api/v1/rooms/:nanoid/members/:userId
 * Change member role (owner only).
 */
router.patch('/:nanoid/members/:userId', requireAuth, (req, res) => {
  // TODO: Validate ownership + update role
  res.json({
    success: true,
    data: { message: 'Role change — not yet implemented' },
  });
});

/**
 * DELETE /api/v1/rooms/:nanoid/members/:userId
 * Kick/ban a member (owner only).
 */
router.delete('/:nanoid/members/:userId', requireAuth, (req, res) => {
  // TODO: Remove or mark as banned
  res.json({
    success: true,
    data: { message: 'Kick/ban — not yet implemented' },
  });
});

// ─── Invites ─────────────────────────────────────────────────

router.post('/:nanoid/invites', requireAuth, (req, res) => {
  res.json({ success: true, data: { message: 'Invite creation — not yet implemented' } });
});

/**
 * GET /api/v1/invites/:code
 * Resolve an invite code.
 */
router.get('/invites/:code', optionalAuth, (req, res) => {
  // Note: this route is mounted on a different path pattern
  res.json({ success: true, data: { message: 'Invite resolution — not yet implemented' } });
});

// ─── Line Locks ──────────────────────────────────────────────

router.get('/:nanoid/locks', optionalAuth, (req, res) => {
  res.json({ success: true, data: [] });
});

router.post('/:nanoid/locks', requireAuth, (req, res) => {
  res.json({ success: true, data: { message: 'Lock creation — not yet implemented' } });
});

router.delete('/:nanoid/locks/:lockId', requireAuth, (req, res) => {
  res.json({ success: true, data: { message: 'Lock deletion — not yet implemented' } });
});

export default router;
