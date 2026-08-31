/**
 * Clerk webhook tests — delivery outcome must match persistence outcome.
 *
 * Svix only retries non-2xx responses, so a database failure that answers 200
 * strands the event permanently. These tests pin the status codes.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';

const { mockSupabase, mockVerify } = vi.hoisted(() => ({
  mockSupabase: { from: vi.fn() },
  mockVerify: vi.fn(),
}));

vi.mock('../services/supabase.js', () => ({ supabase: mockSupabase }));
vi.mock('svix', () => ({
  Webhook: class {
    verify(...args: unknown[]) {
      return mockVerify(...args);
    }
  },
}));

/** A `users` table stub whose write resolves to the given Supabase error. */
function usersTable(error: { message: string } | null) {
  const chain: Record<string, unknown> = {};
  chain.upsert = vi.fn(() => Promise.resolve({ data: null, error }));
  chain.update = vi.fn(() => chain);
  chain.eq = vi.fn(() => Promise.resolve({ data: null, error }));
  return chain;
}

let app: express.Express;

beforeAll(async () => {
  app = express();
  const { default: webhookRoutes } = await import('../routes/webhooks.js');
  app.use('/api/v1/webhooks', express.raw({ type: 'application/json' }), webhookRoutes);
});

function post(body: unknown) {
  return request(app)
    .post('/api/v1/webhooks/clerk')
    .set('Content-Type', 'application/json')
    .set('svix-id', 'msg_1')
    .set('svix-timestamp', String(Math.floor(Date.now() / 1000)))
    .set('svix-signature', 'v1,signature')
    .send(JSON.stringify(body));
}

const USER_CREATED = {
  type: 'user.created',
  data: {
    id: 'clerk_abc',
    email_addresses: [{ email_address: 'dev@example.com' }],
    username: 'dev',
    first_name: 'Dev',
    last_name: 'Eloper',
    image_url: 'https://example.com/a.png',
  },
};

describe('POST /api/v1/webhooks/clerk', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('acknowledges a successful user.created', async () => {
    mockVerify.mockReturnValue(USER_CREATED);
    mockSupabase.from.mockReturnValue(usersTable(null));

    const res = await post(USER_CREATED);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
  });

  it('returns 500 so Svix retries when the user.created upsert fails', async () => {
    mockVerify.mockReturnValue(USER_CREATED);
    mockSupabase.from.mockReturnValue(usersTable({ message: 'deadlock detected' }));

    const res = await post(USER_CREATED);

    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('WEBHOOK_PERSISTENCE_FAILED');
  });

  it('returns 500 so Svix retries when the user.updated write fails', async () => {
    mockVerify.mockReturnValue({ ...USER_CREATED, type: 'user.updated' });
    mockSupabase.from.mockReturnValue(usersTable({ message: 'connection reset' }));

    const res = await post({ type: 'user.updated' });

    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('WEBHOOK_PERSISTENCE_FAILED');
  });

  it('returns 500 so Svix retries when the user.deleted write fails', async () => {
    mockVerify.mockReturnValue({ type: 'user.deleted', data: { id: 'clerk_abc' } });
    mockSupabase.from.mockReturnValue(usersTable({ message: 'connection reset' }));

    const res = await post({ type: 'user.deleted' });

    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('WEBHOOK_PERSISTENCE_FAILED');
  });

  it('acknowledges an event type it does not handle', async () => {
    mockVerify.mockReturnValue({ type: 'session.created', data: { id: 'sess_1' } });
    mockSupabase.from.mockReturnValue(usersTable(null));

    const res = await post({ type: 'session.created' });

    expect(res.status).toBe(200);
    expect(mockSupabase.from).not.toHaveBeenCalled();
  });

  it('rejects a delivery with missing Svix headers without retrying', async () => {
    const res = await request(app)
      .post('/api/v1/webhooks/clerk')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify(USER_CREATED));

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MISSING_SVIX_HEADERS');
  });

  it('rejects an unverifiable signature with 401 rather than 500', async () => {
    mockVerify.mockImplementation(() => {
      throw new Error('No matching signature found');
    });

    const res = await post(USER_CREATED);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_SIGNATURE');
  });
});
