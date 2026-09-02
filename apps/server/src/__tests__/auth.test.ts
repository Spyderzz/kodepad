import { describe, it, expect, vi } from 'vitest';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';

describe('requireAuth middleware', () => {
  it('calls next with AppError(401) when no user attached', () => {
    const req = {} as Parameters<typeof requireAuth>[0];
    const next = vi.fn();

    requireAuth(req, {} as never, next);

    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0][0];
    expect(err).toBeInstanceOf(AppError);
    expect(err).toHaveProperty('statusCode', 401);
    expect(err).toHaveProperty('code', 'UNAUTHORIZED');
    expect((err as AppError).message).toBe('Authentication required');
  });

  it('calls next when user is attached', () => {
    const req = { user: { sub: 'user_abc', email: 'test@test.com' } } as never;
    const next = vi.fn();

    requireAuth(req as Parameters<typeof requireAuth>[0], {} as never, next);
    expect(next).toHaveBeenCalledOnce();
  });
});
