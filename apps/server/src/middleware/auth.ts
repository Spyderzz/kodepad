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
 * Modes:
 *  - `authenticate: false` (default): fails silently on missing OR invalid
 *    tokens — the request continues as anonymous. Routes that need a user still
 *    apply `requireAuth`. A forged/malformed token is treated as "no token" so a
 *    caller gains nothing, but the route layer remains the authority.
 *  - `authenticate: true`: rejects an *invalid* bearer token with 401 while
 *    still passing through a request with no token at all. This closes the
 *    fail-open gap where a tampered token silently downgrades to anonymous on a
 *    route that expected a verified caller — the route's `requireAuth` would
 *    then accept the bogus identity's claims if any leaked through.
 */
export async function clerkAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
  options: { authenticate?: boolean } = {},
): Promise<void> {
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
      next();
      return;
    }

    // Token present but verification failed.
    if (options.authenticate) {
      // Distinguish "no token" from "bad token": only 401 when one was supplied.
      throw new AppError(401, 'INVALID_TOKEN', 'Invalid or expired authentication token');
    }
  } catch (err) {
    // A thrown AppError (from the authenticate branch) is a real rejection;
    // anything else is an unexpected verification error — fail closed if we were
    // asked to authenticate, otherwise fall through as anonymous.
    if (options.authenticate && err instanceof AppError) {
      next(err);
      return;
    }
    if (options.authenticate) {
      next(new AppError(401, 'INVALID_TOKEN', 'Invalid or expired authentication token'));
      return;
    }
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
    next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
    return;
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
    next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
    return;
  }

  if (config.admin.clerk_ids.length === 0) {
    next(new AppError(403, 'FORBIDDEN', 'No admin users configured'));
    return;
  }

  if (!config.admin.clerk_ids.includes(user.sub)) {
    next(new AppError(403, 'FORBIDDEN', 'Admin access required'));
    return;
  }

  next();
}
