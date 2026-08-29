/**
 * MCP User Servers API Tests (Phase 5.8)
 *
 * HTTP integration tests for the room-level MCP server registry API:
 * - GET    /rooms/:nanoid/mcp-servers        — List servers (members)
 * - POST   /rooms/:nanoid/mcp-servers        — Register a server (owner only)
 * - DELETE /rooms/:nanoid/mcp-servers/:name  — Remove a server (owner only)
 * - PATCH  /rooms/:nanoid/mcp-servers/:name  — Toggle server (owner only)
 *
 * Security invariants tested:
 * - MCP_ALLOW_USER_SERVERS=false returns 403
 * - Only HTTP/SSE transports allowed (stdio rejected)
 * - Hostnames restricted to MCP_ALLOWED_HOSTS
 * - Only room owners can register/remove/toggle servers
 *
 * These tests drive the router through supertest against a real Express app so
 * the full middleware + dispatch chain runs (the canonical pattern used by
 * rooms.test.ts). Reaching into router.stack and calling .handle() directly does
 * NOT work — Express's Route.dispatch reads req.method to select the verb
 * handler, and hand-rolled req objects have no method, so the handler never runs.
 */

import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';

// Mock variables MUST use vi.hoisted() so they are available when vi.mock
// factories run (vi.mock is hoisted to the top of the file by vitest).
const mocks = vi.hoisted(() => ({
  mockConfig: {
    mcp: {
      enabled: true,
      allow_user_servers: true,
      max_user_servers: 3,
      allowed_hosts: ['example.com', 'docs.example.com'],
      connect_timeout_ms: 8000,
      tool_call_timeout_ms: 10000,
    },
    admin: { clerk_ids: [] },
  },
  mockLogger: {
    info: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
    error: vi.fn(),
  },
  mockSupabase: {
    from: vi.fn(),
  },
  mockRoomMcpRegistry: {
    loadRoomOverrides: vi.fn().mockResolvedValue([]),
    saveRoomOverrides: vi.fn().mockResolvedValue(undefined),
    addServerToRoom: vi.fn().mockResolvedValue([]),
    removeServerFromRoom: vi.fn().mockResolvedValue([]),
    toggleServer: vi.fn().mockResolvedValue([]),
    connectRoomServers: vi.fn().mockResolvedValue(undefined),
    getRegistryStatus: vi.fn().mockReturnValue({
      room_servers: [],
      limits: { max_servers: 3, allowed_hosts: ['example.com'] },
    }),
  },
}));

vi.mock('../lib/config.js', () => ({ config: mocks.mockConfig }));
vi.mock('../lib/logger.js', () => ({ logger: mocks.mockLogger }));
vi.mock('../services/supabase.js', () => ({ supabase: mocks.mockSupabase }));
vi.mock('../services/mcp/registry.js', () => ({
  roomMcpRegistry: mocks.mockRoomMcpRegistry,
}));

// Auth middleware — attach an authenticated user so requireAuth passes.
vi.mock('../middleware/auth.js', () => ({
  requireAuth: (req: Request, _res: Response, next: NextFunction) => {
    (req as unknown as Record<string, unknown>).user = { sub: 'test-user-clerk-id' };
    next();
  },
}));

/**
 * Build a chainable Supabase mock. All builder methods return `this`; the
 * terminal `.single()` pulls the next queued result. This matches the real
 * PostgrestFilterBuilder shape used by resolveDbUserId / verifyRoomAccess /
 * verifyRoomOwnership in the route module.
 */
function makeDb(results: Array<unknown>): void {
  let index = 0;
  function next() {
    const r = results[index++];
    return Promise.resolve(r ?? { data: null, error: { message: 'unexpected DB call' } });
  }
  const chain: Record<string, unknown> = {
    select: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    delete: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    single: vi.fn(() => next()),
    maybeSingle: vi.fn(() => next()),
    then: (resolve: (v: unknown) => unknown) => resolve(next()),
  };
  mocks.mockSupabase.from.mockReturnValue(chain);
}

/** Results that make verifyRoomOwnership succeed for db-user-id. */
const OWNER_DB = [
  { data: { id: 'db-user-id' }, error: null }, // resolveDbUserId → users.id
  {
    data: {
      room_id: 'room-id',
      role: 'owner',
      rooms: { nanoid: 'test-room', owner_id: 'db-user-id' },
    },
    error: null,
  }, // ownership member query
];

let app: express.Express;

describe('MCP Servers API Routes', () => {
  beforeAll(async () => {
    app = express();
    app.use(express.json());

    const { default: mcpServersRoutes } = await import('../routes/mcpServers.js');
    const { errorHandler } = await import('../middleware/errorHandler.js');

    app.use('/api/v1/rooms', mcpServersRoutes);
    app.use(errorHandler);
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.mockConfig.mcp.allow_user_servers = true;
    mocks.mockConfig.mcp.enabled = true;

    // Re-assert registry defaults cleared by clearAllMocks.
    mocks.mockRoomMcpRegistry.loadRoomOverrides.mockResolvedValue([]);
    mocks.mockRoomMcpRegistry.addServerToRoom.mockResolvedValue([]);
    mocks.mockRoomMcpRegistry.removeServerFromRoom.mockResolvedValue([]);
    mocks.mockRoomMcpRegistry.toggleServer.mockResolvedValue([]);
    mocks.mockRoomMcpRegistry.connectRoomServers.mockResolvedValue(undefined);
    mocks.mockRoomMcpRegistry.getRegistryStatus.mockReturnValue({
      room_servers: [],
      limits: { max_servers: 3, allowed_hosts: ['example.com'] },
    });
  });

  describe('GET /rooms/:nanoid/mcp-servers', () => {
    it('returns 403 when MCP_ALLOW_USER_SERVERS is false', async () => {
      mocks.mockConfig.mcp.allow_user_servers = false;

      const res = await request(app).get('/api/v1/rooms/test-room/mcp-servers');

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('USER_SERVERS_DISABLED');
    });

    it('lists servers for a room member', async () => {
      makeDb([
        { data: { id: 'db-user-id' }, error: null }, // resolveDbUserId
        {
          data: { room_id: 'room-id', role: 'collaborator', rooms: { nanoid: 'test-room' } },
          error: null,
        }, // verifyRoomAccess member query
      ]);
      mocks.mockRoomMcpRegistry.loadRoomOverrides.mockResolvedValue([
        { name: 'srv', url: 'https://example.com/mcp', transport: 'http', enabled: true },
      ]);

      const res = await request(app).get('/api/v1/rooms/test-room/mcp-servers');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.servers)).toBe(true);
      expect(res.body.data.servers).toHaveLength(1);
    });
  });

  describe('POST /rooms/:nanoid/mcp-servers', () => {
    it('rejects stdio transport with 400 INVALID_TRANSPORT', async () => {
      makeDb([...OWNER_DB]);

      const res = await request(app)
        .post('/api/v1/rooms/test-room/mcp-servers')
        .send({ name: 'test-server', url: 'https://example.com/mcp', transport: 'stdio' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_TRANSPORT');
    });

    it('rejects a hostname not in MCP_ALLOWED_HOSTS', async () => {
      makeDb([...OWNER_DB]);
      mocks.mockRoomMcpRegistry.addServerToRoom.mockRejectedValue(
        Object.assign(new Error('Hostname "evil.com" is not in MCP_ALLOWED_HOSTS'), {
          statusCode: 400,
          code: 'HOSTNAME_NOT_ALLOWED',
        }),
      );

      const res = await request(app)
        .post('/api/v1/rooms/test-room/mcp-servers')
        .send({ name: 'test-server', url: 'https://evil.com/mcp', transport: 'http' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('HOSTNAME_NOT_ALLOWED');
    });

    it('returns 403 when the user is not the room owner', async () => {
      makeDb([
        { data: { id: 'db-user-id' }, error: null }, // resolveDbUserId
        {
          data: {
            room_id: 'room-id',
            role: 'collaborator', // not owner
            rooms: { nanoid: 'test-room', owner_id: 'other-user-id' },
          },
          error: null,
        },
      ]);

      const res = await request(app)
        .post('/api/v1/rooms/test-room/mcp-servers')
        .send({ name: 'test-server', url: 'https://example.com/mcp', transport: 'http' });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('NOT_OWNER');
    });

    it('registers a valid HTTP server for the owner', async () => {
      makeDb([...OWNER_DB]);

      const res = await request(app)
        .post('/api/v1/rooms/test-room/mcp-servers')
        .send({ name: 'test-server', url: 'https://example.com/mcp', transport: 'http' });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.server.name).toBe('test-server');
      expect(mocks.mockRoomMcpRegistry.addServerToRoom).toHaveBeenCalled();
      expect(mocks.mockRoomMcpRegistry.connectRoomServers).toHaveBeenCalled();
    });
  });

  describe('DELETE /rooms/:nanoid/mcp-servers/:name', () => {
    it('returns 404 when the server is not found', async () => {
      makeDb([...OWNER_DB]);
      mocks.mockRoomMcpRegistry.removeServerFromRoom.mockRejectedValue(
        Object.assign(new Error('Server "nonexistent" not found'), {
          statusCode: 404,
          code: 'SERVER_NOT_FOUND',
        }),
      );

      const res = await request(app).delete('/api/v1/rooms/test-room/mcp-servers/nonexistent');

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('SERVER_NOT_FOUND');
    });
  });

  describe('PATCH /rooms/:nanoid/mcp-servers/:name', () => {
    it('rejects a non-boolean enabled value with 400', async () => {
      makeDb([...OWNER_DB]);

      const res = await request(app)
        .patch('/api/v1/rooms/test-room/mcp-servers/test-server')
        .send({ enabled: 'not-a-boolean' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_ENABLED');
    });
  });
});
