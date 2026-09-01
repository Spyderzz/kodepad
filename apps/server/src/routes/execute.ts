/**
 * Execute Routes — POST /api/v1/execute
 *
 * Proxies code execution requests to Judge0 CE.
 * POST /          — Run code, answers with the finished result
 * GET  /:token    — Fetch a submission by token (fallback for a slow sandbox)
 */

import { Router, type Request, type Response } from 'express';
import { optionalAuth } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { config } from '../lib/config.js';
import { executeCode, getSubmission } from '../services/judge0.js';
import { supabase } from '../services/supabase.js';
import { logger } from '../lib/logger.js';
import type { ExecutionResult, SupportedLanguage } from '@kodepad/shared';
import { SUPPORTED_LANGUAGES } from '@kodepad/shared';
import { AppError } from '../middleware/errorHandler.js';

const router = Router();

/** Resolve a Clerk subject to the internal `users.id`, or null. */
async function resolveUserId(clerkId: string | undefined): Promise<string | null> {
  if (!clerkId) return null;
  const { data: user } = await supabase
    .from('users')
    .select('id')
    .eq('clerk_id', clerkId)
    .maybeSingle();
  return user?.id ?? null;
}

/**
 * Record a finished run for profile stats.
 *
 * The result is written here rather than on a poll: the run is already complete
 * when this route answers, and the language, source, and caller are all still in
 * hand. The previous flow had to stash them in Redis under the Judge0 token and
 * read them back on the poll, which cost a SETEX plus a GET and a DEL per
 * execution and logged `language: 'unknown'` whenever the stash had expired.
 */
async function logExecution(args: {
  userId: string;
  roomId: string | null;
  language: string;
  code: string;
  result: ExecutionResult;
}): Promise<void> {
  const timeSec = args.result.time ? parseFloat(args.result.time) : 0;
  const { error } = await supabase.from('execution_logs').insert({
    user_id: args.userId,
    room_id: args.roomId,
    language: args.language,
    code: args.code,
    stdout: args.result.stdout,
    stderr: args.result.stderr,
    exit_code: args.result.exit_code,
    cpu_time_ms: Math.round(timeSec * 1000),
    memory_kb: args.result.memory,
    status: args.result.status,
  });
  if (error) {
    logger.debug('Could not log execution', { error: error.message });
  }
}

/**
 * Credit a run towards the college leaderboard, when the room belongs to one.
 * Verifies that the executing user is also an enrolled member of the same college.
 */
async function recordCollegeRun(
  room: { id: string; room_type?: string | null; owner_id?: string | null },
  userId: string,
): Promise<void> {
  if (room.room_type !== 'college' || !room.owner_id) return;

  const { data: ownerCollegeMember } = await supabase
    .from('college_members')
    .select('college_id')
    .eq('user_id', room.owner_id)
    .maybeSingle();

  if (!ownerCollegeMember?.college_id) return;

  // Verify the executing user is also enrolled in the same college
  const { data: userCollegeMember } = await supabase
    .from('college_members')
    .select('college_id')
    .eq('user_id', userId)
    .eq('college_id', ownerCollegeMember.college_id)
    .maybeSingle();

  if (!userCollegeMember) return;

  const { recordActivity } = await import('../services/collegeCommunity.js');
  await recordActivity(ownerCollegeMember.college_id, userId, 'execution_run', 1);
}

/**
 * POST /api/v1/execute
 *
 * Run code and answer with the finished result. The token travels with the
 * result so a client that would rather poll still can.
 *
 * Body: { language: SupportedLanguage, code: string, stdin?: string }
 * Rate limited per user/IP (judge0.rate_limit_per_min).
 */
router.post(
  '/',
  optionalAuth,
  rateLimit({ bucket: 'execute', max_requests: config.judge0.rate_limit_per_min }),
  async (req: Request, res: Response, next) => {
    try {
    const { language, code, stdin, room_nanoid } = req.body as {
      language?: string;
      code?: string;
      stdin?: string;
      room_nanoid?: string;
    };

    // Validate required fields
    if (!language || !code) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Missing required fields: language, code');
    }

    if (typeof code !== 'string' || code.length === 0) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Code must be a non-empty string');
    }

    if (code.length > 500_000) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Code exceeds maximum length of 500,000 characters');
    }

    // Validate language is supported
    if (!SUPPORTED_LANGUAGES.includes(language as SupportedLanguage)) {
      throw new AppError(400, 'UNSUPPORTED_LANGUAGE', `Unsupported language: "${language}"`);
    }

    const result = await executeCode(language as SupportedLanguage, code, stdin);

    // Bookkeeping only from here on: the user has their output, so nothing below
    // may turn a successful run into an error response.
    const reqUser = (req as { user?: { sub?: string } }).user;
    try {
      const userId = await resolveUserId(reqUser?.sub);

      if (userId) {
        // One room read serves both the log row and the college credit; these
        // used to be two separate lookups of the same row.
        let room: { id: string; room_type: string | null; owner_id: string | null } | null = null;
        if (room_nanoid) {
          const { data } = await supabase
            .from('rooms')
            .select('id, room_type, owner_id, is_live, closed_at, room_members(role, user_id)')
            .eq('nanoid', room_nanoid)
            .eq('room_members.user_id', userId)
            .maybeSingle();

          if (data && data.is_live && !data.closed_at) {
            const memberRole = data.room_members?.[0]?.role;
            if (memberRole !== 'banned') {
              if (data.room_type === 'public' || memberRole) {
                room = { id: data.id, room_type: data.room_type, owner_id: data.owner_id };
              }
            }
          }
        }

        await logExecution({
          userId,
          roomId: room?.id ?? null,
          language,
          code,
          result,
        });

        if (room) {
          await recordCollegeRun(room, userId);
        }
      }
    } catch (err) {
      logger.debug('Could not record execution', { error: (err as Error).message });
    }

    res.json({
      success: true,
      data: result,
    });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * GET /api/v1/execute/:token
 *
 * Fetch a submission by token. POST already answers with the result, so this is
 * only reached by a client that chose to poll — it reports status and output and
 * does not log, since POST owns the `execution_logs` row for the run.
 */
router.get('/:token', optionalAuth, async (req: Request, res: Response, next) => {
  try {
  const { token } = req.params;

  if (!token || typeof token !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', 'Token is required');
  }

  const result = await getSubmission(token);

  if (result === null) {
    res.json({
      success: true,
      data: {
        token,
        status: 'Processing',
        stdout: null,
        stderr: null,
        exit_code: null,
        time: null,
        memory: null,
      },
    });
    return;
  }

  res.json({
    success: true,
    data: result,
  });
  } catch (err) {
    next(err);
  }
});

export default router;
