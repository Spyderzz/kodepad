import { describe, it, expect, vi } from 'vitest';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';

describe('requireAuth middleware', () => {
  it('throws 401 when no user attached', () => {
    const req = {} as Parameters<typeof requireAuth>[0];
    const next = vi.fn();

    expect(() => requireAuth(req, {} as never, next)).toThrow(AppError);
    expect(() => requireAuth(req, {} as never, next)).toThrow('Authentication required');
    try {
      requireAuth(req, {} as never, next);
    } catch (err) {
      expect((err as AppError).statusCode).toBe(401);
      expect((err as AppError).code).toBe('UNAUTHORIZED');
    }
  });

  it('calls next when user is attached', () => {
    const req = { user: { sub: 'user_abc', email: 'test@test.com' } } as never;
    const next = vi.fn();

    requireAuth(req as Parameters<typeof requireAuth>[0], {} as never, next);
    expect(next).toHaveBeenCalledOnce();
  });
});
