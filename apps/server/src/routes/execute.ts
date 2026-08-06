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
import { logger } from '../lib/logger.js';
import type { SupportedLanguage } from '@kodepad/shared';
import { SUPPORTED_LANGUAGES } from '@kodepad/shared';
import { AppError } from '../middleware/errorHandler.js';

const router = Router();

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
  rateLimit({ max_tokens: config.judge0.rate_limit_per_min }),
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

    // Record college activity for execution if room is a college room
    const reqUser = (req as { user?: { sub?: string } }).user;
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
              const { recordCollegeActivity } = await import('../services/discovery.js');
              await recordCollegeActivity(collegeMember.college_id, user.id, 'execution_run', 1);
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

  res.json({
    success: true,
    data: result,
  });
});

export default router;
