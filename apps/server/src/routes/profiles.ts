/**
 * Profile Routes — Public profiles, CP accounts, portfolio.
 *
 * GET    /api/v1/users/@:slug           — Public profile (anonymous allowed)
 * GET    /api/v1/profile/me             — Own private profile (auth)
 * PATCH  /api/v1/profile/me             — Update profile (auth)
 * POST   /api/v1/profile/cp-accounts    — Link CP account (auth)
 * GET    /api/v1/profile/cp-accounts    — List CP accounts (auth)
 * DELETE /api/v1/profile/cp-accounts/:platform — Unlink CP account (auth)
 * POST   /api/v1/profile/cp-accounts/:platform/sync — Sync CP stats + verify (auth)
 * POST   /api/v1/profile/portfolio      — Add portfolio item (auth, max 5)
 * PATCH  /api/v1/profile/portfolio/reorder — Reorder portfolio (auth)
 * PATCH  /api/v1/profile/portfolio/:id  — Update portfolio item (auth)
 * DELETE /api/v1/profile/portfolio/:id  — Delete portfolio item (auth)
 */
import { Router, type Request } from 'express';
import { requireAuth, optionalAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { supabase } from '../services/supabase.js';
import * as profilesService from '../services/profiles.js';
import type { CpPlatform, PortfolioItemType } from '@kodepad/shared';

const router = Router();

// ─── Helpers ────────────────────────────────────────────────────────

async function resolveDbUserId(clerkId: string): Promise<string | null> {
  const { data } = await supabase
    .from('users')
    .select('id')
    .eq('clerk_id', clerkId)
    .single();
  return data?.id ?? null;
}

function getReqUser(req: Request): { sub?: string } | undefined {
  return (req as { user?: { sub?: string } }).user;
}

/**
 * Return the authenticated caller's Clerk sub, or throw a structured 401.
 * Used in place of `reqUser?.sub ?? ''` so a missing identity is rejected
 * instead of being passed down as an empty string (which would match no row
 * or, worse, a row with an empty clerk_id).
 */
function requireClerkId(req: Request): string {
  const sub = getReqUser(req)?.sub;
  if (!sub) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  }
  return sub;
}

// ─── GET /api/v1/users/@:slug (PUBLIC) ──────────────────────────────
/**
 * Get a user's public profile by slug.
 * Anonymous access allowed.
 */
router.get('/users/@:slug', optionalAuth, async (req, res, next) => {
  try {
    const slug = req.params.slug as string;
    if (!slug) {
      res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'Slug required' } });
      return;
    }

    const profile = await profilesService.getPublicProfile(slug);
    if (!profile) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'User not found' } });
      return;
    }

    res.json({ success: true, data: profile });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/v1/profile/me (PRIVATE) ───────────────────────────────
/**
 * Get the authenticated user's full profile (includes private fields like email).
 */
router.get('/profile/me', requireAuth, async (req, res, next) => {
  try {
    const reqUser = getReqUser(req);
    if (!reqUser?.sub) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Auth required' } });
      return;
    }
    const userId = await resolveDbUserId(reqUser.sub);
    if (!userId) {
      res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found' } });
      return;
    }

    const { data: user, error } = await supabase
      .from('users')
      .select('id, clerk_id, email, username, display_name, avatar_url, created_at, bio, skills, github_url, twitter_url, website_url, profile_slug')
      .eq('id', userId)
      .single();

    if (error || !user) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'User not found' } });
      return;
    }

    // Also fetch CP accounts and portfolio for the settings page
    const [cpAccounts, portfolio] = await Promise.all([
      profilesService.getMyCpAccounts(reqUser.sub),
      supabase.from('portfolio_items').select('*').eq('user_id', userId).order('position', { ascending: true }),
    ]);

    res.json({
      success: true,
      data: {
        ...user,
        cp_accounts: cpAccounts.data ?? [],
        portfolio: portfolio.data ?? [],
      },
    });
  } catch (err) {
    next(err);
  }
});

// ─── PATCH /api/v1/profile/me ───────────────────────────────────────
/**
 * Update the authenticated user's profile.
 */
router.patch('/profile/me', requireAuth, async (req, res, next) => {
  try {
    const reqUser = getReqUser(req);
    const data = req.body as {
      bio?: string;
      skills?: string[];
      github_url?: string;
      twitter_url?: string;
      website_url?: string;
      profile_slug?: string;
    };

    const result = await profilesService.updateProfile(requireClerkId(req), data);
    if (!result.success) {
      res.status(400).json({ success: false, error: { code: 'UPDATE_FAILED', message: result.message } });
      return;
    }

    res.json({ success: true, data: { message: result.message } });
  } catch (err) {
    next(err);
  }
});

// ─── CP Accounts ────────────────────────────────────────────────────

/**
 * Link a CP account.
 */
router.post('/profile/cp-accounts', requireAuth, async (req, res, next) => {
  try {
    const reqUser = getReqUser(req);
    const { platform, handle } = req.body as { platform: CpPlatform; handle: string };

    const result = await profilesService.linkCpAccount(requireClerkId(req), { platform, handle });
    if (!result.success) {
      res.status(400).json({ success: false, error: { code: 'LINK_FAILED', message: result.message } });
      return;
    }

    res.json({ success: true, data: { message: result.message } });
  } catch (err) {
    next(err);
  }
});

/**
 * List own CP accounts.
 */
router.get('/profile/cp-accounts', requireAuth, async (req, res, next) => {
  try {
    const reqUser = getReqUser(req);
    const result = await profilesService.getMyCpAccounts(requireClerkId(req));
    res.json({ success: true, data: result.data });
  } catch (err) {
    next(err);
  }
});

/**
 * Unlink a CP account.
 */
router.delete('/profile/cp-accounts/:platform', requireAuth, async (req, res, next) => {
  try {
    const reqUser = getReqUser(req);
    const platform = req.params.platform as CpPlatform;

    const result = await profilesService.unlinkCpAccount(requireClerkId(req), platform);
    if (!result.success) {
      res.status(400).json({ success: false, error: { code: 'UNLINK_FAILED', message: result.message } });
      return;
    }

    res.json({ success: true, data: { message: result.message } });
  } catch (err) {
    next(err);
  }
});

/**
 * Sync CP stats and mark verified.
 */
router.post('/profile/cp-accounts/:platform/sync', requireAuth, async (req, res, next) => {
  try {
    const reqUser = getReqUser(req);
    const platform = req.params.platform as CpPlatform;

    const result = await profilesService.syncCpAccount(requireClerkId(req), platform);
    if (!result.success) {
      res.status(400).json({ success: false, error: { code: 'SYNC_FAILED', message: result.message } });
      return;
    }

    res.json({ success: true, data: { message: result.message } });
  } catch (err) {
    next(err);
  }
});

// ─── Portfolio ──────────────────────────────────────────────────────

/**
 * Add a portfolio item.
 */
router.post('/profile/portfolio', requireAuth, async (req, res, next) => {
  try {
    const reqUser = getReqUser(req);
    const { type, title, description, url, thumbnail_url } = req.body as {
      type: PortfolioItemType;
      title: string;
      description?: string;
      url: string;
      thumbnail_url?: string;
    };

    const result = await profilesService.addPortfolioItem(requireClerkId(req), { type, title, description, url, thumbnail_url });
    if (!result.success) {
      res.status(400).json({ success: false, error: { code: 'ADD_FAILED', message: result.message } });
      return;
    }

    res.status(201).json({ success: true, data: { message: result.message } });
  } catch (err) {
    next(err);
  }
});

/**
 * Reorder portfolio items.
 */
router.patch('/profile/portfolio/reorder', requireAuth, async (req, res, next) => {
  try {
    const reqUser = getReqUser(req);
    const { item_ids } = req.body as { item_ids: string[] };

    const result = await profilesService.reorderPortfolio(requireClerkId(req), { item_ids });
    if (!result.success) {
      res.status(400).json({ success: false, error: { code: 'REORDER_FAILED', message: result.message } });
      return;
    }

    res.json({ success: true, data: { message: result.message } });
  } catch (err) {
    next(err);
  }
});

/**
 * Update a portfolio item.
 */
router.patch('/profile/portfolio/:id', requireAuth, async (req, res, next) => {
  try {
    const reqUser = getReqUser(req);
    const id = req.params.id as string;
    const { type, title, description, url, thumbnail_url } = req.body as {
      type?: PortfolioItemType;
      title?: string;
      description?: string;
      url?: string;
      thumbnail_url?: string;
    };

    const result = await profilesService.updatePortfolioItem(requireClerkId(req), { id, type, title, description, url, thumbnail_url });
    if (!result.success) {
      res.status(400).json({ success: false, error: { code: 'UPDATE_FAILED', message: result.message } });
      return;
    }

    res.json({ success: true, data: { message: result.message } });
  } catch (err) {
    next(err);
  }
});

/**
 * Delete a portfolio item.
 */
router.delete('/profile/portfolio/:id', requireAuth, async (req, res, next) => {
  try {
    const reqUser = getReqUser(req);
    const id = req.params.id as string;

    const result = await profilesService.deletePortfolioItem(requireClerkId(req), id);
    if (!result.success) {
      res.status(400).json({ success: false, error: { code: 'DELETE_FAILED', message: result.message } });
      return;
    }

    res.json({ success: true, data: { message: result.message } });
  } catch (err) {
    next(err);
  }
});

export default router;