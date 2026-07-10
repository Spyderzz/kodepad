import { Router } from 'express';
import { optionalAuth } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { config } from '../lib/config.js';

const router = Router();

/**
 * POST /api/v1/execute
 * Submit code for execution via Judge0 CE.
 */
router.post(
  '/',
  optionalAuth,
  rateLimit({ max_tokens: config.judge0.rate_limit_per_min }),
  (req, res) => {
    // TODO: Proxy to Judge0 CE API
    res.json({
      success: true,
      data: { message: 'Code execution — not yet implemented' },
    });
  },
);

/**
 * GET /api/v1/execute/:token
 * Poll for execution result.
 */
router.get('/:token', optionalAuth, (req, res) => {
  // TODO: Proxy result from Judge0 CE
  res.json({
    success: true,
    data: { message: `Execution result for ${req.params.token} — not yet implemented` },
  });
});

export default router;
