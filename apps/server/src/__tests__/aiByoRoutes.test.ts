import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

const mockRedis = vi.hoisted(() => ({
  get: vi.fn(),
  set: vi.fn(),
  del: vi.fn(),
  eval: vi.fn(),
  evalsha: vi.fn(),
}));

const mockSupabase = vi.hoisted(() => {
  let dbRows: Array<{ id: string; user_id: string; provider: string; encrypted_key: string; key_hint: string; is_active: boolean }> = [];
  return {
    _setRows: (rows: typeof dbRows) => { dbRows = rows; },
    from: vi.fn((table: string) => {
      if (table === 'users') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn((col: string, val: string) => ({
              single: vi.fn(async () => ({ data: { id: 'db-user-123', tier: 'free' }, error: null })),
              maybeSingle: vi.fn(async () => ({ data: { id: 'db-user-123', tier: 'free' }, error: null })),
            })),
          })),
        };
      }
      if (table === 'user_ai_keys') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(async () => ({ data: dbRows, error: null })),
              order: vi.fn(async () => ({ data: dbRows, error: null })),
            })),
          })),
          upsert: vi.fn((row: any) => {
            const existingIdx = dbRows.findIndex((r) => r.user_id === row.user_id && r.provider === row.provider);
            const saved = { id: 'key-id-1', ...row };
            if (existingIdx >= 0) {
              dbRows[existingIdx] = saved;
            } else {
              dbRows.push(saved);
            }
            return {
              select: vi.fn(() => ({
                single: vi.fn(async () => ({ data: saved, error: null })),
              })),
            };
          }),
          delete: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(async () => {
                dbRows = [];
                return { error: null };
              }),
            })),
          })),
        };
      }
      return { select: vi.fn() };
    }),
  };
});

vi.mock('../services/redis.js', () => ({
  redis: mockRedis,
}));

vi.mock('../services/supabase.js', () => ({
  supabase: mockSupabase,
}));

vi.mock('../middleware/auth.js', () => ({
  requireAuth: (req: any, res: any, next: any) => {
    req.user = { sub: 'clerk-user-123' };
    next();
  },
}));

vi.mock('../lib/config.js', () => ({
  config: {
    groq: { api_key: 'test', model: 'llama3-70b-8192', rate_limit_per_min: 20 },
    gemini: { api_key: 'test', free_model: 'gemini-2.0-flash', pro_model: 'gemini-2.0-pro', rate_limit_per_min: 30 },
    openrouter: { api_key: 'test', assist_model: 'test-model', complete_model: 'test-complete', rate_limit_per_min: 30 },
    ai_keys_master_key: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    mcp: { enabled: false },
  },
}));

// Mock global fetch for key validation
global.fetch = vi.fn().mockImplementation(async (url: string) => {
  if (url.includes('api.openai.com')) {
    return { ok: true, status: 200, json: async () => ({ data: [] }) };
  }
  if (url.includes('api.anthropic.com')) {
    return { ok: true, status: 200, json: async () => ({ id: 'msg_1' }) };
  }
  return { ok: true, status: 200 };
}) as any;

import aiRouter from '../routes/ai.js';

describe('AI BYO Key Routes', () => {
  let app: express.Express;

  beforeEach(() => {
    vi.clearAllMocks();
    mockSupabase._setRows([]);
    app = express();
    app.use(express.json());
    app.use('/api/v1/ai', aiRouter);
  });

  it('POST /api/v1/ai/keys validates and stores an encrypted BYO key', async () => {
    const res = await request(app)
      .post('/api/v1/ai/keys')
      .send({
        provider: 'openai',
        api_key: 'sk-proj-test1234567890abcdef1234',
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.provider).toBe('openai');
    expect(res.body.data.key_hint).toBe('sk-proj...1234');
    expect(res.body.data).not.toHaveProperty('encrypted_key');
    expect(mockRedis.del).toHaveBeenCalledWith('cache:byo_keys:db-user-123');
  });

  it('GET /api/v1/ai/keys returns user keys with hints only', async () => {
    mockSupabase._setRows([
      {
        id: 'k1',
        user_id: 'db-user-123',
        provider: 'anthropic',
        encrypted_key: 'enc-blob',
        key_hint: 'sk-ant-...5678',
        is_active: true,
      },
    ]);

    const res = await request(app).get('/api/v1/ai/keys');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].provider).toBe('anthropic');
    expect(res.body.data[0].key_hint).toBe('sk-ant-...5678');
    expect(res.body.data[0]).not.toHaveProperty('encrypted_key');
  });

  it('DELETE /api/v1/ai/keys/:provider removes key and invalidates cache', async () => {
    const res = await request(app).delete('/api/v1/ai/keys/openai');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(mockRedis.del).toHaveBeenCalledWith('cache:byo_keys:db-user-123');
  });

  it('GET /api/v1/ai/status returns pooled provider info and user byo status', async () => {
    const res = await request(app).get('/api/v1/ai/status');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.pooled_providers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'openrouter', available: true }),
        expect.objectContaining({ name: 'gemini', available: true }),
        expect.objectContaining({ name: 'groq', available: true }),
      ])
    );
  });
});
