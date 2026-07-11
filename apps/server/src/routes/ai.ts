/**
 * AI Routes — Ghost Text Completions via Groq
 *
 * POST /api/v1/ai/complete — Get ghost text completion
 * POST /api/v1/ai/stream — Stream ghost text via SSE
 *
 * Both endpoints accept: { contextBefore, contextAfter?, language }
 * Returns: { completion: string } or SSE stream of tokens
 */
import { Router, type Request, type Response } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { config } from '../lib/config.js';
import { getCompletion, streamCompletion } from '../services/groq.js';

const router = Router();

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
  rateLimit({ max_tokens: config.groq.rate_limit_per_min }),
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
  rateLimit({ max_tokens: config.groq.rate_limit_per_min }),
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

export default router;
