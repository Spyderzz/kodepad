/**
 * College Verification Routes
 *
 * POST   /api/v1/colleges/verify/request  — Send OTP to .edu email
 * POST   /api/v1/colleges/verify/confirm  — Verify OTP code
 * GET    /api/v1/colleges/verify/status   — Get verification status
 */
import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { logger } from '../lib/logger.js';
import * as collegeService from '../services/college.js';
import { supabase } from '../services/supabase.js';

const router = Router();

/**
 * POST /api/v1/colleges/verify/request
 * Send an OTP to a .edu email address.
 */
router.post('/verify/request', requireAuth, async (req, res, next) => {
  try {
    const { email } = req.body ?? {};
    if (!email || typeof email !== 'string') {
      res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'Email is required' } });
      return;
    }

    const result = await collegeService.requestVerification(email.toLowerCase().trim());

    if (!result.success) {
      res.status(400).json({ success: false, error: { code: 'VERIFICATION_FAILED', message: result.message } });
      return;
    }

    res.json({
      success: true,
      data: {
        message: result.message,
        college_name: result.college_name,
      },
    });
  } catch (err) {
    logger.error('College verify request error', { error: (err as Error).message });
    next(err);
  }
});

/**
 * POST /api/v1/colleges/verify/confirm
 * Confirm an OTP code to verify college affiliation.
 */
router.post('/verify/confirm', requireAuth, async (req, res, next) => {
  try {
    const { email, code } = req.body ?? {};
    if (!email || !code) {
      res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'Email and code are required' } });
      return;
    }

    const reqAny = req as unknown as Record<string, unknown>;
    const userId = (reqAny.user as { sub?: string })?.sub;

    // Resolve DB user ID
    const { data: user } = await supabase
      .from('users')
      .select('id')
      .eq('clerk_id', userId)
      .single();

    if (!user) {
      res.status(400).json({ success: false, error: { code: 'USER_NOT_SYNCED', message: 'Account not synced' } });
      return;
    }

    const result = await collegeService.confirmVerification(
      email.toLowerCase().trim(),
      code.trim(),
      user.id,
    );

    if (!result.success) {
      res.status(400).json({ success: false, error: { code: 'VERIFICATION_FAILED', message: result.message } });
      return;
    }

    res.json({ success: true, data: result.college });
  } catch (err) {
    logger.error('College verify confirm error', { error: (err as Error).message });
    next(err);
  }
});

/**
 * GET /api/v1/colleges/verify/status
 * Get the current user's college verification status.
 */
router.get('/verify/status', requireAuth, async (req, res, next) => {
  try {
    const reqAny = req as unknown as Record<string, unknown>;
    const clerkId = (reqAny.user as { sub?: string })?.sub;

    const { data: user } = await supabase
      .from('users')
      .select('id')
      .eq('clerk_id', clerkId)
      .single();

    if (!user) {
      res.json({ success: true, data: { isVerified: false } });
      return;
    }

    const status = await collegeService.getVerificationStatus(user.id);
    res.json({ success: true, data: status });
  } catch (err) {
    next(err);
  }
});

export default router;
