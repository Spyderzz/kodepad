import type { Request, Response, NextFunction } from 'express';
import { AppError } from './errorHandler.js';
import { verifyToken } from '../services/clerk.js';
import { config } from '../lib/config.js';

/**
 * Express augmentation — attach user claims to the request.
 * Used via `(req as AuthRequest).user` for type safety in route handlers.
 */
export interface AuthRequest extends Request {
  user: {
    sub: string;
    email: string;
  };
  userId?: string;
}

/**
 * Clerk JWT verification middleware.
 * Extracts Bearer token from Authorization header, verifies with Clerk,
 * and attaches `req.user` with `{ sub, email }` claims.
 *
 * Fails silently on missing/invalid tokens — request continues as anonymous.
 * Use `requireAuth` on routes that need authentication.
 */
export async function clerkAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      next();
      return;
    }

    const token = authHeader.slice(7);
    const payload = await verifyToken(token);

    if (payload?.sub) {
      (req as unknown as Record<string, unknown>).user = {
        sub: payload.sub,
        email: payload.email ?? '',
      };
    }
  } catch {
    // Silently fail — request continues as anonymous
  }

  next();
}

/**
 * Require authenticated user.
 * Throws 401 if no user claims are attached to the request.
 */
export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const user = (req as unknown as Record<string, unknown>).user as
    | { sub: string }
    | undefined;

  if (!user?.sub) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  }

  next();
}

/**
 * Optional auth — attaches user if token present, continues regardless.
 * This is the default behavior from `clerkAuth`; this middleware is
 * provided for explicit use in route definitions where auth is optional.
 */
export function optionalAuth(_req: Request, _res: Response, next: NextFunction): void {
  next();
}

/**
 * Require admin privileges.
 * The authenticated user's Clerk sub must be in the ADMIN_CLERK_IDS env var.
 * Must be used AFTER `requireAuth`.
 */
export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  const user = (req as unknown as Record<string, unknown>).user as
    | { sub: string }
    | undefined;

  if (!user?.sub) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  }

  if (config.admin.clerk_ids.length === 0) {
    throw new AppError(403, 'FORBIDDEN', 'No admin users configured');
  }

  if (!config.admin.clerk_ids.includes(user.sub)) {
    throw new AppError(403, 'FORBIDDEN', 'Admin access required');
  }

  next();
}
