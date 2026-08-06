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
 */
import { Router, type Request, type Response } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { config } from '../lib/config.js';
import { getCompletion, streamCompletion } from '../services/groq.js';
import { explainCode, suggestFix, generateTests } from '../services/gemini.js';

const router = Router();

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
  rateLimit({ max_tokens: config.gemini.rate_limit_per_min }),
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
  rateLimit({ max_tokens: config.gemini.rate_limit_per_min }),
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
  rateLimit({ max_tokens: config.gemini.rate_limit_per_min }),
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

    try {
      await generateTests(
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
    }
  },
);

export default router;
