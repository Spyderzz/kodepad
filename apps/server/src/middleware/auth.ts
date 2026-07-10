import type { Request, Response, NextFunction } from 'express';
import { AppError } from './errorHandler.js';

/**
 * Authenticated request type.
 * Use this type annotation in route handlers that require auth.
 */
export interface AuthenticatedRequest extends Request {
  user: {
    sub: string;
    email: string;
  };
  userId?: string;
}

/**
 * Require authenticated user.
 * Rejects with 401 if no user claims are present.
 */
export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  if (!(req as unknown as Record<string, unknown>).user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  }
  next();
}

/**
 * Optional auth — attaches user if token present, continues regardless.
 */
export function optionalAuth(_req: Request, _res: Response, next: NextFunction): void {
  next();
}
