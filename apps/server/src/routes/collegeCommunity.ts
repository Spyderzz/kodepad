/**
 * College Community Routes — Leaderboards & Events
 *
 * GET    /api/v1/colleges/:id/leaderboard          — Get weekly leaderboard (member)
 * GET    /api/v1/colleges/:id/leaderboard/me       — Get current user's rank (member)
 * GET    /api/v1/colleges/:id/events               — List events (member)
 * GET    /api/v1/colleges/:id/events/:eventId      — Get event details with registrations (member)
 * POST   /api/v1/colleges/:id/events               — Create event (college_admin)
 * PUT    /api/v1/colleges/:id/events/:eventId      — Update event (college_admin)
 * DELETE /api/v1/colleges/:id/events/:eventId      — Delete event (college_admin)
 * POST   /api/v1/colleges/:id/events/:eventId/register    — Register for event (member)
 * DELETE /api/v1/colleges/:id/events/:eventId/register    — Cancel registration (member)
 */
import { Router } from 'express';
import type { Request } from 'express';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';
import { requireCollegeAdmin } from '../middleware/collegeAdmin.js';
import { logger } from '../lib/logger.js';
import * as collegeCommunityService from '../services/collegeCommunity.js';
import { supabase } from '../services/supabase.js';

const router = Router();

function getClerkId(req: Request): string | undefined {
  return ((req as unknown as Record<string, unknown>).user as { sub?: string } | undefined)?.sub;
}

/**
 * GET /api/v1/colleges/:id/leaderboard
 * Get the weekly leaderboard for a college.
 * Query params: week (YYYY-WW), limit (default 50)
 */
router.get('/:id/leaderboard', requireAuth, async (req, res, next) => {
  try {
    const clerkId = getClerkId(req);
    const collegeId = req.params.id as string;
    const week = req.query.week as string | undefined;
    const limit = Math.min(parseInt(req.query.limit as string) || 50, 100);

    if (!clerkId) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Auth required' } });
      return;
    }

    // Verify user is a member of this college
    const { data: user } = await supabase
      .from('users')
      .select('id')
      .eq('clerk_id', clerkId)
      .single();

    if (!user) {
      res.status(401).json({ success: false, error: { code: 'USER_NOT_SYNCED', message: 'Account not synced' } });
      return;
    }

    const { data: member } = await supabase
      .from('college_members')
      .select('id')
      .eq('college_id', collegeId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!member) {
      res.status(403).json({ success: false, error: { code: 'NOT_MEMBER', message: 'Not a member of this college' } });
      return;
    }

    const leaderboard = await collegeCommunityService.getLeaderboard(collegeId, week, limit);
    res.json({ success: true, data: leaderboard });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/colleges/:id/leaderboard/me
 * Get the current user's rank on the leaderboard.
 * Query param: week (YYYY-WW)
 */
router.get('/:id/leaderboard/me', requireAuth, async (req, res, next) => {
  try {
    const clerkId = getClerkId(req);
    const collegeId = req.params.id as string;
    const week = req.query.week as string | undefined;

    if (!clerkId) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Auth required' } });
      return;
    }

    const { data: user } = await supabase
      .from('users')
      .select('id')
      .eq('clerk_id', clerkId)
      .single();

    if (!user) {
      res.status(401).json({ success: false, error: { code: 'USER_NOT_SYNCED', message: 'Account not synced' } });
      return;
    }

    const { data: member } = await supabase
      .from('college_members')
      .select('id')
      .eq('college_id', collegeId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!member) {
      res.status(403).json({ success: false, error: { code: 'NOT_MEMBER', message: 'Not a member of this college' } });
      return;
    }

    const rank = await collegeCommunityService.getUserRank(collegeId, user.id, week);
    res.json({ success: true, data: rank });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/colleges/:id/events
 * List events for a college.
 * Query params: upcoming (bool), past (bool), event_type (workshop|challenge|hackathon), limit, offset
 */
router.get('/:id/events', requireAuth, async (req, res, next) => {
  try {
    const clerkId = getClerkId(req);
    const collegeId = req.params.id as string;

    if (!clerkId) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Auth required' } });
      return;
    }

    const { data: user } = await supabase
      .from('users')
      .select('id')
      .eq('clerk_id', clerkId)
      .single();

    if (!user) {
      res.status(401).json({ success: false, error: { code: 'USER_NOT_SYNCED', message: 'Account not synced' } });
      return;
    }

    const { data: member } = await supabase
      .from('college_members')
      .select('id')
      .eq('college_id', collegeId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!member) {
      res.status(403).json({ success: false, error: { code: 'NOT_MEMBER', message: 'Not a member of this college' } });
      return;
    }

    const query = {
      upcoming: req.query.upcoming === 'true',
      past: req.query.past === 'true',
      event_type: req.query.event_type as 'workshop' | 'challenge' | 'hackathon' | undefined,
      limit: Math.min(parseInt(req.query.limit as string) || 20, 50),
      offset: parseInt(req.query.offset as string) || 0,
    };

    const events = await collegeCommunityService.getEvents(collegeId, query);
    res.json({ success: true, data: events });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/colleges/:id/events/:eventId
 * Get event details with registrations (member)
 */
router.get('/:id/events/:eventId', requireAuth, async (req, res, next) => {
  try {
    const clerkId = getClerkId(req);
    const collegeId = req.params.id as string;
    const eventId = req.params.eventId as string;

    if (!clerkId) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Auth required' } });
      return;
    }

    const { data: user } = await supabase
      .from('users')
      .select('id')
      .eq('clerk_id', clerkId)
      .single();

    if (!user) {
      res.status(401).json({ success: false, error: { code: 'USER_NOT_SYNCED', message: 'Account not synced' } });
      return;
    }

    const { data: member } = await supabase
      .from('college_members')
      .select('id')
      .eq('college_id', collegeId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!member) {
      res.status(403).json({ success: false, error: { code: 'NOT_MEMBER', message: 'Not a member of this college' } });
      return;
    }

    // Get event
    const { data: event, error: eventError } = await supabase
      .from('college_events')
      .select('*')
      .eq('id', eventId)
      .eq('college_id', collegeId)
      .single();

    if (eventError || !event) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Event not found' } });
      return;
    }

    // Get registrations with user info
    const registrations = await collegeCommunityService.getEventRegistrations(eventId);

    // Check if current user is registered
    const isRegistered = await collegeCommunityService.isRegistered(eventId, user.id);

    res.json({
      success: true,
      data: {
        event,
        registrations,
        isRegistered,
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/colleges/:id/events
 * Create a new college event (college admin only).
 */
router.post('/:id/events', requireAuth, requireCollegeAdmin('id'), async (req, res, next) => {
  try {
    const clerkId = getClerkId(req);
    const collegeId = req.params.id as string;

    const { data: user } = await supabase
      .from('users')
      .select('id')
      .eq('clerk_id', clerkId)
      .single();

    if (!user) {
      res.status(401).json({ success: false, error: { code: 'USER_NOT_SYNCED', message: 'Account not synced' } });
      return;
    }

    const result = await collegeCommunityService.createEvent(collegeId, req.body, user.id);
    if (!result.success) {
      res.status(400).json({ success: false, error: { code: 'CREATE_FAILED', message: result.message } });
      return;
    }

    res.status(201).json({ success: true, data: result.event, message: result.message });
  } catch (err) {
    next(err);
  }
});

/**
 * PUT /api/v1/colleges/:id/events/:eventId
 * Update a college event (college admin only).
 */
router.put('/:id/events/:eventId', requireAuth, requireCollegeAdmin('id'), async (req, res, next) => {
  try {
    const collegeId = req.params.id as string;
    const eventId = req.params.eventId as string;

    // BUG-018 fix: verify the event belongs to this college before updating
    const { data: event } = await supabase
      .from('college_events')
      .select('id')
      .eq('id', eventId)
      .eq('college_id', collegeId)
      .maybeSingle();

    if (!event) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Event not found in this college' } });
      return;
    }

    const result = await collegeCommunityService.updateEvent(eventId, req.body);
    if (!result.success) {
      res.status(400).json({ success: false, error: { code: 'UPDATE_FAILED', message: result.message } });
      return;
    }
    res.json({ success: true, data: result.event, message: result.message });
  } catch (err) {
    next(err);
  }
});

/**
 * DELETE /api/v1/colleges/:id/events/:eventId
 * Delete a college event (college admin only).
 */
router.delete('/:id/events/:eventId', requireAuth, requireCollegeAdmin('id'), async (req, res, next) => {
  try {
    const collegeId = req.params.id as string;
    const eventId = req.params.eventId as string;

    // BUG-018 fix: verify the event belongs to this college before deleting
    const { data: event } = await supabase
      .from('college_events')
      .select('id')
      .eq('id', eventId)
      .eq('college_id', collegeId)
      .maybeSingle();

    if (!event) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Event not found in this college' } });
      return;
    }

    const result = await collegeCommunityService.deleteEvent(eventId);
    if (!result.success) {
      res.status(400).json({ success: false, error: { code: 'DELETE_FAILED', message: result.message } });
      return;
    }
    res.json({ success: true, message: result.message });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/colleges/:id/events/:eventId/register
 * Register for an event (member only).
 */
router.post('/:id/events/:eventId/register', requireAuth, async (req, res, next) => {
  try {
    const clerkId = getClerkId(req);
    const collegeId = req.params.id as string;
    const eventId = req.params.eventId as string;

    if (!clerkId) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Auth required' } });
      return;
    }

    const { data: user } = await supabase
      .from('users')
      .select('id')
      .eq('clerk_id', clerkId)
      .single();

    if (!user) {
      res.status(401).json({ success: false, error: { code: 'USER_NOT_SYNCED', message: 'Account not synced' } });
      return;
    }

    const { data: member } = await supabase
      .from('college_members')
      .select('id')
      .eq('college_id', collegeId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!member) {
      res.status(403).json({ success: false, error: { code: 'NOT_MEMBER', message: 'Not a member of this college' } });
      return;
    }

    const result = await collegeCommunityService.registerForEvent(eventId, user.id);
    if (!result.success) {
      res.status(400).json({ success: false, error: { code: 'REGISTER_FAILED', message: result.message } });
      return;
    }

    res.json({ success: true, message: result.message });
  } catch (err) {
    next(err);
  }
});

/**
 * DELETE /api/v1/colleges/:id/events/:eventId/register
 * Cancel registration for an event (member only).
 */
router.delete('/:id/events/:eventId/register', requireAuth, async (req, res, next) => {
  try {
    const clerkId = getClerkId(req);
    const collegeId = req.params.id as string;
    const eventId = req.params.eventId as string;

    if (!clerkId) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Auth required' } });
      return;
    }

    const { data: user } = await supabase
      .from('users')
      .select('id')
      .eq('clerk_id', clerkId)
      .single();

    if (!user) {
      res.status(401).json({ success: false, error: { code: 'USER_NOT_SYNCED', message: 'Account not synced' } });
      return;
    }

    const { data: member } = await supabase
      .from('college_members')
      .select('id')
      .eq('college_id', collegeId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!member) {
      res.status(403).json({ success: false, error: { code: 'NOT_MEMBER', message: 'Not a member of this college' } });
      return;
    }

    const result = await collegeCommunityService.cancelRegistration(eventId, user.id);
    if (!result.success) {
      res.status(400).json({ success: false, error: { code: 'CANCEL_FAILED', message: result.message } });
      return;
    }

    res.json({ success: true, message: result.message });
  } catch (err) {
    next(err);
  }
});

export default router;