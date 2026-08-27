/**
 * Execute Routes — POST /api/v1/execute
 *
 * Proxies code execution requests to Judge0 CE.
 * POST /          — Submit code, returns token
 * GET  /:token    — Poll for execution result
 */

import { Router, type Request, type Response } from 'express';
import { optionalAuth } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { config } from '../lib/config.js';
import { submitCode, getSubmission } from '../services/judge0.js';
import { supabase } from '../services/supabase.js';
import { redis } from '../services/redis.js';
import { logger } from '../lib/logger.js';
import type { SupportedLanguage } from '@kodepad/shared';
import { SUPPORTED_LANGUAGES } from '@kodepad/shared';
import { AppError } from '../middleware/errorHandler.js';

const router = Router();

const EXEC_CTX_TTL_SECONDS = 900; // 15 min — enough to survive polling

/**
 * Store the submit-time context (language, code, room, user) keyed by
 * Judge0 token so the GET /:token poll can log an accurate execution_logs row.
 */
async function stashExecContext(
  token: string,
  ctx: { language: string; code: string; roomNanoid?: string; clerkId?: string; roomId?: string },
): Promise<void> {
  try {
    await redis.setex(`exec:ctx:${token}`, EXEC_CTX_TTL_SECONDS, JSON.stringify(ctx));
  } catch (err) {
    logger.debug('Could not stash execution context', { error: (err as Error).message });
  }
}

async function getExecContext(token: string): Promise<{
  language: string;
  code: string;
  roomId: string | null;
  clerkId: string | null;
} | null> {
  try {
    const raw = await redis.get(`exec:ctx:${token}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      language?: string;
      code?: string;
      roomId?: string | null;
      clerkId?: string | null;
    };
    return {
      language: parsed.language ?? '',
      code: parsed.code ?? '',
      roomId: parsed.roomId ?? null,
      clerkId: parsed.clerkId ?? null,
    };
  } catch {
    return null;
  }
}

/**
 * POST /api/v1/execute
 *
 * Submit code for execution. Returns a token immediately.
 * The client polls GET /:token for the result.
 *
 * Body: { language: SupportedLanguage, code: string, stdin?: string }
 * Rate limited per user/IP (judge0.rate_limit_per_min).
 */
router.post(
  '/',
  optionalAuth,
  rateLimit({ bucket: 'execute', max_requests: config.judge0.rate_limit_per_min }),
  async (req: Request, res: Response) => {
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

    const token = await submitCode(language as SupportedLanguage, code, stdin);

    // Stash submit context for accurate execution_logs on polling
    const reqUser = (req as { user?: { sub?: string } }).user;
    let resolvedRoomId: string | null = null;
    try {
      if (room_nanoid) {
        const { data: room } = await supabase
          .from('rooms')
          .select('id')
          .eq('nanoid', room_nanoid)
          .maybeSingle();
        resolvedRoomId = room?.id ?? null;
      }
    } catch {
      resolvedRoomId = null;
    }
    await stashExecContext(token, {
      language,
      code,
      roomId: resolvedRoomId ?? undefined,
      clerkId: reqUser?.sub,
      roomNanoid: room_nanoid,
    });

    // Record college activity for execution if room is a college room
    if (room_nanoid && reqUser?.sub) {
      try {
        // Resolve clerk_id -> db user_id
        const { data: user } = await supabase
          .from('users')
          .select('id')
          .eq('clerk_id', reqUser.sub)
          .single();

        if (user) {
          // Find room and its college (via owner's college membership)
          const { data: room } = await supabase
            .from('rooms')
            .select('id, room_type, owner_id')
            .eq('nanoid', room_nanoid)
            .single();

          if (room?.room_type === 'college' && room.owner_id) {
            const { data: collegeMember } = await supabase
              .from('college_members')
              .select('college_id')
              .eq('user_id', room.owner_id)
              .maybeSingle();

            if (collegeMember?.college_id) {
              const { recordActivity } = await import('../services/collegeCommunity.js');
              await recordActivity(collegeMember.college_id, user.id, 'execution_run', 1);
            }
          }
        }
      } catch (collegeErr) {
        logger.debug('Could not record college activity for execution', { error: (collegeErr as Error).message });
      }
    }

    res.json({
      success: true,
      data: { token },
    });
  },
);

/**
 * GET /api/v1/execute/:token
 *
 * Poll for execution result by token.
 * Returns null result fields when execution is still processing.
 */
router.get('/:token', optionalAuth, async (req: Request, res: Response) => {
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

  // Log the completed execution for profile stats (best-effort, non-blocking)
  try {
    const ctx = await getExecContext(token);
    const reqUser = (req as { user?: { sub?: string } }).user;
    let userId: string | null = null;

    if (reqUser?.sub) {
      const { data: user } = await supabase
        .from('users')
        .select('id')
        .eq('clerk_id', reqUser.sub)
        .maybeSingle();
      userId = user?.id ?? null;
    } else if (ctx?.clerkId) {
      const { data: user } = await supabase
        .from('users')
        .select('id')
        .eq('clerk_id', ctx.clerkId)
        .maybeSingle();
      userId = user?.id ?? null;
    }

    if (userId) {
      const timeSec = result.time ? parseFloat(result.time) : 0;
      await supabase.from('execution_logs').insert({
        user_id: userId,
        room_id: ctx?.roomId ?? null,
        language: ctx?.language ?? 'unknown',
        code: ctx?.code ?? '',
        stdout: result.stdout,
        stderr: result.stderr,
        exit_code: result.exit_code,
        cpu_time_ms: Math.round(timeSec * 1000),
        memory_kb: result.memory,
        status: result.status,
      });
      // Clean up stash
      try { await redis.del(`exec:ctx:${token}`); } catch { /* ignore */ }
    }
  } catch (logErr) {
    logger.debug('Could not log execution', { error: (logErr as Error).message });
  }

  res.json({
    success: true,
    data: result,
  });
});

export default router;
