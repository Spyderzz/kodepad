import { describe, it, expect } from 'vitest';
import { AppError } from '../middleware/errorHandler.js';

describe('AppError', () => {
  it('creates error with status code and code', () => {
    const error = new AppError(401, 'UNAUTHORIZED', 'Authentication required');
    expect(error.statusCode).toBe(401);
    expect(error.code).toBe('UNAUTHORIZED');
    expect(error.message).toBe('Authentication required');
    expect(error.name).toBe('AppError');
  });

  it('accepts optional details', () => {
    const error = new AppError(400, 'VALIDATION_ERROR', 'Invalid input', {
      field: 'email',
    });
    expect(error.details).toEqual({ field: 'email' });
  });
});
