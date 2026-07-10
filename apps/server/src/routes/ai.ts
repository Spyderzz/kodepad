import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { config } from '../lib/config.js';

const router = Router();

/**
 * POST /api/v1/ai/complete
 * Ghost text autocomplete via Groq.
 * Returns SSE stream or JSON with completion.
 */
router.post(
  '/complete',
  requireAuth,
  rateLimit({ max_tokens: config.groq.rate_limit_per_min }),
  (req, res) => {
    // TODO: Call Groq API, stream response via SSE
    res.json({
      success: true,
      data: { message: 'Ghost text completion — not yet implemented' },
    });
  },
);

export default router;
