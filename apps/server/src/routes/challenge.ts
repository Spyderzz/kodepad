/**
 * Challenge Routes — Challenge Rooms API.
 *
 * POST   /api/v1/rooms/:nanoid/challenge/questions         — Add question (owner)
 * GET    /api/v1/rooms/:nanoid/challenge/questions         — List questions (member)
 * PATCH  /api/v1/rooms/:nanoid/challenge/questions/:qId    — Edit question (owner)
 * DELETE /api/v1/rooms/:nanoid/challenge/questions/:qId    — Delete question (owner)
 * POST   /api/v1/rooms/:nanoid/challenge/start             — Start challenge (owner)
 * POST   /api/v1/rooms/:nanoid/challenge/end               — End challenge (owner)
 * GET    /api/v1/rooms/:nanoid/challenge/sessions          — Get sessions (owner)
 * POST   /api/v1/rooms/:nanoid/challenge/submit            — Submit answer (candidate)
 * GET    /api/v1/rooms/:nanoid/challenge/results           — Export results (owner)
 * POST   /api/v1/rooms/:nanoid/challenge/join              — Join as candidate
 */
import { Router, type Request, type Response, type NextFunction } from 'express';
import { requireAuth, optionalAuth } from '../middleware/auth.js';
import { supabase } from '../services/supabase.js';
import { logger } from '../lib/logger.js';
import * as challengeService from '../services/challenge.js';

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

async function findRoomByNanoid(nanoid: string) {
  const { data } = await supabase
    .from('rooms')
    .select('id, room_type, owner_id, challenge_status')
    .eq('nanoid', nanoid)
    .maybeSingle();
  return data;
}

function getClerkId(req: Request): string | undefined {
  return (req as { user?: { sub?: string } }).user?.sub;
}

// ─── Question Bank ──────────────────────────────────────────────────

/**
 * POST /api/v1/rooms/:nanoid/challenge/questions
 * Add a question (owner only).
 */
router.post(
  '/rooms/:nanoid/challenge/questions',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const clerkId = getClerkId(req);
      const dbUserId = await resolveDbUserId(clerkId ?? '');
      if (!dbUserId) {
        res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found' } });
        return;
      }

      const room = await findRoomByNanoid(req.params.nanoid as string);
      if (!room) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Room not found' } });
        return;
      }

      if (room.owner_id !== dbUserId) {
        res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Owner only' } });
        return;
      }

      const result = await challengeService.addQuestion(room.id, req.body, dbUserId);
      if (!result.success) {
        res.status(400).json({ success: false, error: { code: 'ADD_FAILED', message: result.message } });
        return;
      }

      res.status(201).json({ success: true, data: result.question, message: result.message });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * GET /api/v1/rooms/:nanoid/challenge/questions
 * List questions (room member or owner).
 */
router.get(
  '/rooms/:nanoid/challenge/questions',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const clerkId = getClerkId(req);
      const dbUserId = await resolveDbUserId(clerkId ?? '');
      if (!dbUserId) {
        res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found' } });
        return;
      }

      const room = await findRoomByNanoid(req.params.nanoid as string);
      if (!room) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Room not found' } });
        return;
      }

      // Check if user is owner or room member
      if (room.owner_id !== dbUserId) {
        const { data: member } = await supabase
          .from('room_members')
          .select('id')
          .eq('room_id', room.id)
          .eq('user_id', dbUserId)
          .maybeSingle();

        if (!member) {
          res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Not authorized to access challenge questions for this room' } });
          return;
        }
      }

      const questions = await challengeService.getQuestions(room.id);
      res.json({ success: true, data: questions });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * PATCH /api/v1/rooms/:nanoid/challenge/questions/:qId
 * Edit a question (owner only).
 */
router.patch(
  '/rooms/:nanoid/challenge/questions/:qId',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const clerkId = getClerkId(req);
      const dbUserId = await resolveDbUserId(clerkId ?? '');
      if (!dbUserId) {
        res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found' } });
        return;
      }

      const room = await findRoomByNanoid(req.params.nanoid as string);
      if (!room) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Room not found' } });
        return;
      }

      const result = await challengeService.updateQuestion(room.id, req.params.qId as string, dbUserId, req.body);
      if (!result.success) {
        const code = result.message === 'Not authorized' ? 'FORBIDDEN' : 'UPDATE_FAILED';
        res.status(code === 'FORBIDDEN' ? 403 : 400).json({ success: false, error: { code, message: result.message } });
        return;
      }

      res.json({ success: true, data: result.question, message: result.message });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * DELETE /api/v1/rooms/:nanoid/challenge/questions/:qId
 * Delete a question (owner only).
 */
router.delete(
  '/rooms/:nanoid/challenge/questions/:qId',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const clerkId = getClerkId(req);
      const dbUserId = await resolveDbUserId(clerkId ?? '');
      if (!dbUserId) {
        res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found' } });
        return;
      }

      const room = await findRoomByNanoid(req.params.nanoid as string);
      if (!room) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Room not found' } });
        return;
      }

      const result = await challengeService.deleteQuestion(room.id, req.params.qId as string, dbUserId);
      if (!result.success) {
        res.status(400).json({ success: false, error: { code: 'DELETE_FAILED', message: result.message } });
        return;
      }

      res.json({ success: true, data: { message: result.message } });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Challenge Lifecycle ────────────────────────────────────────────

/**
 * POST /api/v1/rooms/:nanoid/challenge/start
 * Start the challenge (owner only).
 */
router.post(
  '/rooms/:nanoid/challenge/start',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const clerkId = getClerkId(req);
      const dbUserId = await resolveDbUserId(clerkId ?? '');
      const room = await findRoomByNanoid(req.params.nanoid as string);

      if (!dbUserId || !room) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } });
        return;
      }

      // BUG-017 fix: verify ownership at the route level
      if (room.owner_id !== dbUserId) {
        res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Only the room owner can start a challenge' } });
        return;
      }

      const result = await challengeService.startChallenge(room.id, dbUserId);
      if (!result.success) {
        res.status(400).json({ success: false, error: { code: 'START_FAILED', message: result.message } });
        return;
      }

      res.json({ success: true, data: { message: result.message } });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /challenge/end
 * End the challenge (owner only).
 */
router.post(
  '/rooms/:nanoid/challenge/end',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const clerkId = getClerkId(req);
      const dbUserId = await resolveDbUserId(clerkId ?? '');
      const room = await findRoomByNanoid(req.params.nanoid as string);

      if (!dbUserId || !room) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } });
        return;
      }

      // BUG-017 fix: verify ownership at the route level
      if (room.owner_id !== dbUserId) {
        res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Only the room owner can end a challenge' } });
        return;
      }

      const result = await challengeService.endChallenge(room.id, dbUserId);
      if (!result.success) {
        res.status(400).json({ success: false, error: { code: 'END_FAILED', message: result.message } });
        return;
      }

      res.json({ success: true, data: { message: result.message } });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Sessions / Join / Submit / Results ─────────────────────────────

/**
 * GET /api/v1/rooms/:nanoid/challenge/sessions
 * Get candidate sessions (owner/interviewer).
 */
router.get(
  '/rooms/:nanoid/challenge/sessions',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const clerkId = getClerkId(req);
      const dbUserId = await resolveDbUserId(clerkId ?? '');
      const room = await findRoomByNanoid(req.params.nanoid as string);

      if (!dbUserId || !room) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } });
        return;
      }

      if (room.owner_id !== dbUserId) {
        res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Owner only' } });
        return;
      }

      const sessions = await challengeService.getCandidateSessions(room.id);
      res.json({ success: true, data: sessions });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/v1/rooms/:nanoid/challenge/join
 * Join as candidate.
 */
router.post(
  '/rooms/:nanoid/challenge/join',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const clerkId = getClerkId(req);
      const dbUserId = await resolveDbUserId(clerkId ?? '');
      const room = await findRoomByNanoid(req.params.nanoid as string);

      if (!dbUserId || !room) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } });
        return;
      }

      const result = await challengeService.joinChallenge(room.id, dbUserId);
      if (!result.success) {
        res.status(400).json({ success: false, error: { code: 'JOIN_FAILED', message: result.message } });
        return;
      }

      res.json({ success: true, data: result.session, message: result.message });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /api/v1/rooms/:nanoid/challenge/submit
 * Submit answer for current question (candidate).
 */
router.post(
  '/rooms/:nanoid/challenge/submit',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const clerkId = getClerkId(req);
      const dbUserId = await resolveDbUserId(clerkId ?? '');
      const room = await findRoomByNanoid(req.params.nanoid as string);

      if (!dbUserId || !room) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } });
        return;
      }

      const session = await challengeService.getActiveSession(room.id, dbUserId);
      if (!session) {
        res.status(400).json({ success: false, error: { code: 'NOT_JOINED', message: 'Not in an active challenge' } });
        return;
      }

      const { question_id, code } = (req.body ?? {}) as { question_id?: unknown; code?: unknown };
      if (!question_id || typeof question_id !== 'string' || typeof code !== 'string') {
        res.status(400).json({
          success: false,
          error: { code: 'BAD_REQUEST', message: 'question_id (string) and code (string) are required' },
        });
        return;
      }

      const result = await challengeService.submitAnswer(session.id, dbUserId, { question_id, code });
      if (!result.success) {
        res.status(400).json({ success: false, error: { code: 'SUBMIT_FAILED', message: result.message } });
        return;
      }

      res.json({ success: true, data: { passed: result.passed, total: result.total }, message: result.message });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * GET /api/v1/rooms/:nanoid/challenge/results
 * Export results (owner).
 */
router.get(
  '/rooms/:nanoid/challenge/results',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const clerkId = getClerkId(req);
      const dbUserId = await resolveDbUserId(clerkId ?? '');
      const room = await findRoomByNanoid(req.params.nanoid as string);

      if (!dbUserId || !room) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } });
        return;
      }

      if (room.owner_id !== dbUserId) {
        res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Owner only' } });
        return;
      }

      const results = await challengeService.getRoomResults(room.id);
      res.json({ success: true, data: results });
    } catch (err) {
      next(err);
    }
  },
);

export default router;