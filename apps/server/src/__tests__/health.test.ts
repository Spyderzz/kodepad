import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import apiRoutes from '../routes/index.js';
import { errorHandler, notFoundHandler } from '../middleware/errorHandler.js';

// Mock dependency checks so the health route doesn't hit real Redis/Supabase.
vi.mock('../services/supabase.js', () => ({
  supabase: { from: vi.fn() },
  checkDbConnection: vi.fn().mockResolvedValue(true),
  hasReadReplica: false,
  resolveDbUserId: vi.fn().mockResolvedValue('u1'),
}));
vi.mock('../services/redis.js', () => ({
  redis: {
    status: 'ready',
    connect: vi.fn(),
    ping: vi.fn().mockResolvedValue('PONG'),
    evalsha: vi.fn().mockResolvedValue([1, 59, 0]),
    eval: vi.fn().mockResolvedValue([1, 59, 0]),
  },
  checkRedisConnection: vi.fn().mockResolvedValue(true),
}));
vi.mock('../services/pgPool.js', () => ({
  checkPooledDbConnection: vi.fn().mockResolvedValue(null),
}));

const testApp = express();
testApp.use(express.json());
testApp.use('/api/v1', apiRoutes);
testApp.use(notFoundHandler);
testApp.use(errorHandler);

describe('GET /api/v1/health', () => {
  it('returns ok status', async () => {
    const res = await request(testApp).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.uptime).toBeGreaterThan(0);
    expect(res.body.data.timestamp).toBeDefined();
    expect(res.body.data.dependencies.supabase).toBe('ok');
    expect(res.body.data.dependencies.redis).toBe('ok');
  });
});

describe('GET /api/v1/nonexistent', () => {
  it('returns 404 for unknown routes', async () => {
    const res = await request(testApp).get('/api/v1/nonexistent');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
