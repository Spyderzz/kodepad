/**
 * College Verification Routes
 *
 * POST   /api/v1/colleges/verify/request     — Send OTP to .edu email
 * POST   /api/v1/colleges/verify/confirm     — Verify OTP code
 * GET    /api/v1/colleges/verify/status      — Get verification status
 * POST   /api/v1/colleges/register           — Institution DNS-based registration
 * GET    /api/v1/colleges/admin/pending      — List pending colleges (admin)
 * POST   /api/v1/colleges/admin/approve/:id  — Approve college (admin)
 * POST   /api/v1/colleges/admin/reject/:id   — Reject college (admin)
 */
import { Router } from 'express';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { config } from '../lib/config.js';
import { logger } from '../lib/logger.js';
import * as collegeService from '../services/college.js';
import { supabase } from '../services/supabase.js';

const router = Router();

// OTP request and confirm are the two abuse-sensitive flows here: one sprays
// email, the other brute-forces a six-digit code. Both fail closed — if the
// counter is unavailable we would rather return 503 than serve unbounded
// attempts. The separate buckets stop confirm attempts from consuming the
// request budget and vice versa.
const otpRequestLimit = rateLimit({
  bucket: 'college:otp-request',
  max_requests: config.rate_limit.sensitive_per_min,
  fail_open: false,
});
const otpConfirmLimit = rateLimit({
  bucket: 'college:otp-confirm',
  max_requests: config.rate_limit.sensitive_per_min,
  fail_open: false,
});
const registerLimit = rateLimit({
  bucket: 'college:register',
  max_requests: config.rate_limit.sensitive_per_min,
});

/**
 * POST /api/v1/colleges/verify/request
 * Send an OTP to a .edu email address.
 */
router.post('/verify/request', requireAuth, otpRequestLimit, async (req, res, next) => {
  try {
    const reqAny = req as unknown as Record<string, unknown>;
    const clerkId = (reqAny.user as { sub?: string })?.sub;
    const callerEmail = (reqAny.user as { email?: string })?.email ?? '';

    const { email } = req.body ?? {};
    if (!email || typeof email !== 'string') {
      res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'Email is required' } });
      return;
    }

    // The OTP must be sent to — and confirmed against — the caller's own
    // Clerk-verified email. A caller is only authenticated, never anonymous, but
    // Clerk does not guarantee an email is present, so refuse when it is missing.
    if (!callerEmail) {
      res.status(400).json({ success: false, error: { code: 'NO_EMAIL', message: 'Your account has no verified email address' } });
      return;
    }

    if (email.toLowerCase().trim() !== callerEmail.toLowerCase()) {
      res.status(403).json({ success: false, error: { code: 'EMAIL_MISMATCH', message: 'You can only verify your own email address' } });
      return;
    }

    // Per-user rate limit (5 OTP requests / hour) — prevents OTP email spraying
    if (clerkId) {
      const allowed = await collegeService.checkUserOtpLimit(clerkId);
      if (!allowed) {
        res.status(429).json({ success: false, error: { code: 'RATE_LIMITED', message: 'Too many verification requests. Please try again later.' } });
        return;
      }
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
router.post('/verify/confirm', requireAuth, otpConfirmLimit, async (req, res, next) => {
  try {
    const reqAny = req as unknown as Record<string, unknown>;
    const userClaims = reqAny.user as { sub?: string; email?: string };
    const callerEmail = userClaims?.email ?? '';

    const { email, code } = req.body ?? {};
    if (!email || !code) {
      res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'Email and code are required' } });
      return;
    }

    // The code being confirmed must belong to the caller's own Clerk-verified
    // email. Without this, any signed-in caller could confirm an OTP sent to a
    // mailbox they do not control and claim verification at that college.
    if (!callerEmail || email.toLowerCase().trim() !== callerEmail.toLowerCase()) {
      res.status(403).json({ success: false, error: { code: 'EMAIL_MISMATCH', message: 'You can only confirm verification for your own email address' } });
      return;
    }

    const userId = userClaims?.sub;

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
      callerEmail,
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

/**
 * POST /api/v1/colleges/register
 * Institution-initiated registration via DNS TXT record verification.
 */
router.post('/register', requireAuth, registerLimit, async (req, res, next) => {
  try {
    const { domain, name, email } = req.body ?? {};

    if (!domain || !name || !email) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION', message: 'domain, name, and email are required' },
      });
      return;
    }

    const result = await collegeService.registerInstitution(
      String(domain).trim(),
      String(name).trim(),
      String(email).trim(),
    );

    if (!result.success) {
      res.status(400).json({ success: false, error: { code: 'REGISTRATION_FAILED', message: result.message } });
      return;
    }

    res.json({ success: true, data: { college: result.college, message: result.message } });
  } catch (err) {
    logger.error('College register error', { error: (err as Error).message });
    next(err);
  }
});

/**
 * GET /api/v1/colleges/admin/pending
 * List all pending college registrations (admin only).
 */
router.get('/admin/pending', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const colleges = await collegeService.getPendingColleges();
    res.json({ success: true, data: colleges });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/colleges/admin/approve/:id
 * Approve a pending college registration (admin only).
 */
router.post('/admin/approve/:id', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const collegeId = req.params.id as string;
    const result = await collegeService.approveCollege(collegeId);

    if (!result.success) {
      res.status(400).json({ success: false, error: { code: 'APPROVE_FAILED', message: result.message } });
      return;
    }

    res.json({ success: true, data: { college: result.college, message: result.message } });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/colleges/admin/reject/:id
 * Reject a pending college registration (admin only).
 */
router.post('/admin/reject/:id', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const collegeId = req.params.id as string;
    const { reason } = req.body ?? {};
    const result = await collegeService.rejectCollege(collegeId, reason ?? undefined);

    if (!result.success) {
      res.status(400).json({ success: false, error: { code: 'REJECT_FAILED', message: result.message } });
      return;
    }

    res.json({ success: true, data: { message: result.message } });
  } catch (err) {
    next(err);
  }
});

export default router;
