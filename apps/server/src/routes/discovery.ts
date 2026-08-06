/**
 * Discovery Routes
 *
 * GET /api/v1/rooms/discover — Discoverable room feed with filters
 */
import { Router } from 'express';
import { optionalAuth } from '../middleware/auth.js';
import { discoverRooms, getLanguages } from '../services/discovery.js';
import { supabase } from '../services/supabase.js';

const router = Router();

/**
 * GET /api/v1/rooms/discover
 * Returns paginated discoverable rooms with trending scores.
 *
 * Query params:
 *   tab       - 'live' | 'trending' | 'my_college' | 'tutorials' (default: 'live')
 *   language  - Filter by language (e.g., 'python')
 *   q         - Search query (matches title and description)
 *   limit     - Items per page (default: 20, max: 50)
 *   offset    - Pagination offset
 */
router.get('/', optionalAuth, async (req, res, next) => {
  try {
    const reqAny = req as unknown as Record<string, unknown>;
    const userClaims = reqAny.user as { sub?: string } | undefined;

    // Resolve user's college_id if authenticated
    let collegeId: string | undefined;
    if (userClaims?.sub) {
      try {
        const { data: user } = await supabase
          .from('users')
          .select('id')
          .eq('clerk_id', userClaims.sub)
          .single();

        if (user) {
          const { data: membership } = await supabase
            .from('college_members')
            .select('college_id')
            .eq('user_id', user.id)
            .maybeSingle();

          if (membership) {
            collegeId = membership.college_id;
          }
        }
      } catch {
        collegeId = undefined;
      }
    }

    const result = await discoverRooms({
      tab: req.query.tab as string | undefined,
      language: req.query.language as string | undefined,
      college_id: collegeId,
      q: req.query.q as string | undefined,
      limit: parseInt(req.query.limit as string) || 20,
      offset: parseInt(req.query.offset as string) || 0,
      userId: userClaims?.sub ?? null,
    });

    res.json({
      success: true,
      data: result.rooms,
      meta: { total: result.total },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/rooms/discover/languages
 * Returns list of available languages for filter dropdown.
 */
router.get('/languages', async (_req, res, next) => {
  try {
    const languages = await getLanguages();
    res.json({ success: true, data: languages });
  } catch (err) {
    next(err);
  }
});

export default router;
