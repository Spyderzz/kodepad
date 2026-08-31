import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';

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

import { app } from '../index.js';

describe('GET /api/v1/health', () => {
  it('returns ok status', async () => {
    const res = await request(app).get('/api/v1/health');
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
    const res = await request(app).get('/api/v1/nonexistent');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
