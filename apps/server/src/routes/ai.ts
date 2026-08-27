/**
 * AI Routes — Ghost Text Completions via Groq + Gemini Flash Assistance
 *
 * Groq endpoints:
 *   POST /api/v1/ai/complete  — Get ghost text completion
 *   POST /api/v1/ai/stream    — Stream ghost text via SSE
 *
 * Gemini endpoints:
 *   POST /api/v1/ai/explain   — Explain selected code (SSE)
 *   POST /api/v1/ai/fix       — Suggest fix for error (SSE)
 *   POST /api/v1/ai/test      — Generate unit tests (SSE)
 *   POST /api/v1/ai/implement — Implement code from comment (Pro, SSE)
 */
import { Router, type Request, type Response, type NextFunction } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { config } from '../lib/config.js';
import { getCompletion, streamCompletion } from '../services/groq.js';
import { explainCode, suggestFix, generateTests, generateFromComment } from '../services/gemini.js';
import { supabase } from '../services/supabase.js';
import { logAiUsage, estimateTokens, markAiUsageAccepted } from '../services/aiUsage.js';

const router = Router();

// ─── Helpers ─────────────────────────────────────────────────────────

/**
 * Resolve a room UUID from a room nanoid (or null if not provided/invalid).
 */
async function resolveRoomIdFromNanoid(nanoid?: string): Promise<string | null> {
  if (!nanoid) return null;
  try {
    const { data } = await supabase
      .from('rooms')
      .select('id')
      .eq('nanoid', nanoid)
      .maybeSingle();
    return data?.id ?? null;
  } catch {
    return null;
  }
}

/**
 * Resolve Supabase user id from Clerk sub.
 */
async function resolveDbUserId(clerkId: string): Promise<string | null> {
  const { data } = await supabase
    .from('users')
    .select('id')
    .eq('clerk_id', clerkId)
    .single();
  return data?.id ?? null;
}

// ─── Groq: Ghost Text ──────────────────────────────────────────

/**
 * POST /api/v1/ai/complete
 *
 * Get a ghost text completion for the code context before the cursor.
 * Used by the client when the user pauses typing.
 *
 * Body: { contextBefore: string, contextAfter?: string, language: string }
 * Rate limit: groq.rate_limit_per_min per user
 */
router.post(
  '/complete',
  requireAuth,
  rateLimit({ bucket: 'ai:groq', max_requests: config.groq.rate_limit_per_min }),
  async (req: Request, res: Response) => {
    const { contextBefore, contextAfter, language } = req.body as {
      contextBefore?: string;
      contextAfter?: string;
      language?: string;
    };

    if (!contextBefore || typeof contextBefore !== 'string') {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'contextBefore is required' },
      });
      return;
    }

    const userId = ((req as unknown as Record<string, unknown>).user as { sub?: string })?.sub;

    try {
      const result = await getCompletion(
        {
          contextBefore,
          contextAfter,
          language: language ?? 'javascript',
        },
        userId,
      );

      res.json({ success: true, data: result });
    } catch (err) {
      res.status(502).json({
        success: false,
        error: {
          code: 'COMPLETION_FAILED',
          message: 'Failed to generate completion — AI service unavailable',
        },
      });
    }
  },
);

/**
 * POST /api/v1/ai/stream
 *
 * Stream a ghost text completion via Server-Sent Events.
 * Tokens arrive as SSE data events.
 * The client reads tokens incrementally for inline display.
 */
router.post(
  '/stream',
  requireAuth,
  rateLimit({ bucket: 'ai:groq', max_requests: config.groq.rate_limit_per_min }),
  async (req: Request, res: Response) => {
    const { contextBefore, contextAfter, language } = req.body as {
      contextBefore?: string;
      contextAfter?: string;
      language?: string;
    };

    if (!contextBefore || typeof contextBefore !== 'string') {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'contextBefore is required' },
      });
      return;
    }

    // Set SSE headers
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const userId = ((req as unknown as Record<string, unknown>).user as { sub?: string })?.sub;

    await streamCompletion(
      {
        contextBefore,
        contextAfter,
        language: language ?? 'javascript',
      },
      res,
      userId,
    );
  },
);

// ─── Gemini: Code Assistance ───────────────────────────────────

/**
 * POST /api/v1/ai/explain
 *
 * Explain selected code via Gemini Flash.
 * Streams explanation tokens via SSE.
 *
 * Body: { code: string, language: string }
 */
router.post(
  '/explain',
  requireAuth,
  rateLimit({ bucket: 'ai:gemini', max_requests: config.gemini.rate_limit_per_min }),
  async (req: Request, res: Response) => {
    const { code, language } = req.body as {
      code?: string;
      language?: string;
    };

    if (!code) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'code is required' },
      });
      return;
    }

    // Set SSE headers
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const userId = ((req as unknown as Record<string, unknown>).user as { sub?: string })?.sub;
    const roomNanoid = req.body?.room_nanoid as string | undefined;

    try {
      await explainCode(
        { code, language: language ?? 'plaintext' },
        res,
        userId,
      );
    } catch (err) {
      // If response hasn't ended yet, send error
      try {
        res.write(`data: ${JSON.stringify({ error: 'Explain failed', done: true })}\n\n`);
        res.end();
      } catch {
        // Response may have already been closed
      }
    } finally {
      // Log AI usage after stream completes
      if (userId && roomNanoid) {
        const dbUserId = await resolveDbUserId(userId);
        const roomId = await resolveRoomIdFromNanoid(roomNanoid);
        if (dbUserId && roomId) {
          await logAiUsage(roomId, dbUserId, 'explain', language ?? 'plaintext', 1, null, { char_count: code.length });
        }
      }
    }
  },
);

/**
 * POST /api/v1/ai/fix
 *
 * Suggest a fix for code with an error message via Gemini Flash.
 * Streams fix tokens via SSE.
 *
 * Body: { code: string, language: string, errorMessage?: string }
 */
router.post(
  '/fix',
  requireAuth,
  rateLimit({ bucket: 'ai:gemini', max_requests: config.gemini.rate_limit_per_min }),
  async (req: Request, res: Response) => {
    const { code, language, errorMessage } = req.body as {
      code?: string;
      language?: string;
      errorMessage?: string;
    };

    if (!code) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'code is required' },
      });
      return;
    }

    // Set SSE headers
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const userId = ((req as unknown as Record<string, unknown>).user as { sub?: string })?.sub;
    const roomNanoid = req.body?.room_nanoid as string | undefined;

    try {
      await suggestFix(
        { code, language: language ?? 'plaintext', errorMessage },
        res,
        userId,
      );
    } catch (err) {
      try {
        res.write(`data: ${JSON.stringify({ error: 'Fix suggestion failed', done: true })}\n\n`);
        res.end();
      } catch {
        // Response may have already been closed
      }
    } finally {
      if (userId && roomNanoid) {
        const dbUserId = await resolveDbUserId(userId);
        const roomId = await resolveRoomIdFromNanoid(roomNanoid);
        if (dbUserId && roomId) {
          await logAiUsage(roomId, dbUserId, 'fix', language ?? 'plaintext', 1, null, { char_count: code.length, error_message: errorMessage });
        }
      }
    }
  },
);

/**
 * POST /api/v1/ai/test
 *
 * Generate unit tests for selected code via Gemini Flash.
 * Streams test code via SSE.
 *
 * Body: { code: string, language: string }
 */
router.post(
  '/test',
  requireAuth,
  rateLimit({ bucket: 'ai:gemini', max_requests: config.gemini.rate_limit_per_min }),
  async (req: Request, res: Response) => {
    const { code, language } = req.body as {
      code?: string;
      language?: string;
    };

    if (!code) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'code is required' },
      });
      return;
    }

    // Set SSE headers
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const userId = ((req as unknown as Record<string, unknown>).user as { sub?: string })?.sub;
    const roomNanoid = req.body?.room_nanoid as string | undefined;
    let generatedTests = '';

    try {
      generatedTests = await generateTests(
        { code, language: language ?? 'plaintext' },
        res,
        userId,
      );
    } catch (err) {
      try {
        res.write(`data: ${JSON.stringify({ error: 'Test generation failed', done: true })}\n\n`);
        res.end();
      } catch {
        // Response may have already been closed
      }
    } finally {
      if (userId && roomNanoid) {
        const dbUserId = await resolveDbUserId(userId);
        const roomId = await resolveRoomIdFromNanoid(roomNanoid);
        if (dbUserId && roomId) {
          await logAiUsage(roomId, dbUserId, 'test', language ?? 'plaintext', 1, null, { char_count: code.length, code: generatedTests });
        }
      }
    }
  },
);

// ─── AI-09: Implement from comment (Pro tier) ─────────────────────

/**
 * POST /api/v1/ai/implement
 *
 * Generate implementation code from a comment via Gemini Flash.
 * Gated to Pro tier only.
 * Streams code tokens via SSE.
 *
 * Body: { comment: string, code: string, language: string, room_nanoid?: string }
 */
router.post(
  '/implement',
  requireAuth,
  rateLimit({ bucket: 'ai:gemini', max_requests: config.gemini.rate_limit_per_min }),
  async (req: Request, res: Response) => {
    const userId = ((req as unknown as Record<string, unknown>).user as { sub?: string })?.sub;
    if (!userId) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Auth required' } });
      return;
    }

    // Pro tier check
    const { data: user } = await supabase
      .from('users')
      .select('id, tier')
      .eq('clerk_id', userId)
      .single();

    if (!user || user.tier !== 'pro') {
      res.status(403).json({
        success: false,
        error: { code: 'PRO_REQUIRED', message: 'Pro tier required for AI code implementation' },
      });
      return;
    }

    const { comment, code, language, room_nanoid } = req.body as {
      comment?: string;
      code?: string;
      language?: string;
      room_nanoid?: string;
    };

    if (!comment || !code) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION', message: 'comment and code are required' },
      });
      return;
    }

    // SSE headers
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    try {
      const fullText = await generateFromComment(
        { comment, code, language: language ?? 'plaintext' },
        res,
        userId,
      );

      if (room_nanoid) {
        const roomId = await resolveRoomIdFromNanoid(room_nanoid);
        if (roomId) {
          await logAiUsage(roomId, user.id, 'implement', language ?? 'plaintext', estimateTokens(fullText), true, { char_count: code.length, code: fullText });
        }
      }
    } catch (err) {
      try {
        res.write(`data: ${JSON.stringify({ error: 'Implementation failed', done: true })}\n\n`);
        res.end();
      } catch {
        // Response may have already been closed
      }
    }
  },
);

// ─── AI usage accepted (client inserts code) ───────────────────────

/**
 * POST /api/v1/ai/:logId/accepted
 *
 * Mark an AI usage log entry as accepted (user inserted the generated code).
 */
router.post('/:logId/accepted', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = ((req as unknown as Record<string, unknown>).user as { sub?: string })?.sub;
    const logId = req.params.logId as string;

    if (!userId || !logId) {
      res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'Invalid request' } });
      return;
    }

    const dbUserId = await resolveDbUserId(userId);
    if (!dbUserId) {
      res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found' } });
      return;
    }

    const result = await markAiUsageAccepted(logId, dbUserId);
    if (!result.success) {
      res.status(400).json({ success: false, error: { code: 'UPDATE_FAILED', message: result.message } });
      return;
    }

    res.json({ success: true, data: { message: result.message } });
  } catch (err) {
    next(err);
  }
});

export default router;
