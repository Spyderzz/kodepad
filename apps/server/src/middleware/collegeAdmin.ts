/**
 * College Admin Middleware
 *
 * Verifies that the authenticated user is a college admin
 * for the college identified by a route parameter.
 */
import type { Request, Response, NextFunction } from 'express';
import { supabase } from '../services/supabase.js';

/**
 * Require that the authenticated user is a college admin.
 *
 * @param collegeIdParam - Route parameter name that holds the college ID (default: 'id')
 */
export function requireCollegeAdmin(collegeIdParam: string = 'id') {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const reqAny = req as unknown as Record<string, unknown>;
      const clerkId = (reqAny.user as { sub?: string } | undefined)?.sub;

      if (!clerkId) {
        res.status(401).json({
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
        });
        return;
      }

      // Resolve Supabase user ID from Clerk ID
      let user: { id: string } | null = null;
      try {
        const { data } = await supabase
          .from('users')
          .select('id')
          .eq('clerk_id', clerkId)
          .single();
        user = data;
      } catch {
        user = null;
      }

      if (!user) {
        res.status(401).json({
          success: false,
          error: { code: 'USER_NOT_FOUND', message: 'User not found in database' },
        });
        return;
      }

      const collegeId = req.params[collegeIdParam] as string | undefined;
      if (!collegeId) {
        res.status(400).json({
          success: false,
          error: { code: 'VALIDATION', message: 'College ID parameter required' },
        });
        return;
      }

      // Check if user is a college admin
      const { data: admin } = await supabase
        .from('college_admins')
        .select('id')
        .eq('college_id', collegeId)
        .eq('user_id', user.id)
        .maybeSingle();

      if (!admin) {
        res.status(403).json({
          success: false,
          error: { code: 'FORBIDDEN', message: 'College admin access required' },
        });
        return;
      }

      // Attach resolved db user id for downstream use
      (req as unknown as Record<string, unknown>).dbUserId = user.id;

      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Resolve the Supabase user ID from the Clerk JWT sub claim.
 * Attaches it to `req.dbUserId` if found.
 */
export async function resolveDbUserId(clerkId: string): Promise<string | null> {
  try {
    const { data } = await supabase
      .from('users')
      .select('id')
      .eq('clerk_id', clerkId)
      .single();
    return data?.id ?? null;
  } catch {
    return null;
  }
}
