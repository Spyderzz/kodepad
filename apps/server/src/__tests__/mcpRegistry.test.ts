/**
 * MCP Registry Tests (Phase 5.8)
 *
 * Tests for the room-level MCP server registry:
 * - Transport validation (stdio rejected)
 * - Max servers enforcement
 * - Hostname validation (MCP_ALLOWED_HOSTS)
 * - Owner/collaborator permission checks
 * - MCP_ALLOW_USER_SERVERS feature gate
 * - CRUD operations
 * - Room lifecycle (connect/disconnect)
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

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
  },
  mockLogger: {
    info: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
    error: vi.fn(),
  },
  mockSupabase: {
    from: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    // The real chains are:
    //   READ:  from('rooms').select('...').eq('nanoid', x).single()  — single() returns a promise
    //   WRITE: from('rooms').update({...}).eq('nanoid', x)           — eq() is awaited directly
    // `eq` stays chainable for the read path; `update` hands back a one-off object
    // whose own `eq` returns the awaited write result, so neither chain breaks.
    eq: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data: null, error: null }),
    update: vi.fn().mockImplementation(() => ({
      eq: vi.fn().mockResolvedValue({ error: null }),
    })),
  },
  mockCreateHttpTransport: vi.fn().mockReturnValue({
    transport: { start: vi.fn(), send: vi.fn(), close: vi.fn() },
    endpoint: 'https://example.com/mcp',
  }),
  mockClient: {
    connect: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    listTools: vi.fn().mockResolvedValue({ tools: [] }),
    callTool: vi.fn().mockResolvedValue({ content: [{ type: 'text', text: 'test' }], isError: false }),
  },
}));

vi.mock('../lib/config.js', () => ({ config: mocks.mockConfig }));
vi.mock('../lib/logger.js', () => ({ logger: mocks.mockLogger }));
vi.mock('../services/supabase.js', () => ({ supabase: mocks.mockSupabase }));
vi.mock('../services/mcp/transports/http.js', () => ({
  createHttpTransport: mocks.mockCreateHttpTransport,
}));
vi.mock('@modelcontextprotocol/sdk/client/index.js', () => ({
  Client: vi.fn().mockImplementation(() => mocks.mockClient),
}));

import { RoomMcpRegistry } from '../services/mcp/registry.js';

describe('RoomMcpRegistry', () => {
  let registry: RoomMcpRegistry;

  beforeEach(() => {
    vi.clearAllMocks();
    registry = new RoomMcpRegistry();
    mocks.mockConfig.mcp.allow_user_servers = true;
    mocks.mockConfig.mcp.enabled = true;
    mocks.mockConfig.mcp.max_user_servers = 3;
    mocks.mockConfig.mcp.allowed_hosts = ['example.com', 'docs.example.com'];
  });

  afterEach(async () => {
    await registry.disconnectRoomServers('test-room');
  });

  describe('connectRoomServers', () => {
    it('does nothing when MCP_ALLOW_USER_SERVERS is false', async () => {
      mocks.mockConfig.mcp.allow_user_servers = false;

      await registry.connectRoomServers('test-room', [
        { name: 'test', url: 'https://example.com/mcp', transport: 'http', enabled: true },
      ]);

      expect(mocks.mockCreateHttpTransport).not.toHaveBeenCalled();
      expect(mocks.mockClient.connect).not.toHaveBeenCalled();
    });

    it('does nothing when MCP_ENABLED is false', async () => {
      mocks.mockConfig.mcp.enabled = false;

      await registry.connectRoomServers('test-room', [
        { name: 'test', url: 'https://example.com/mcp', transport: 'http', enabled: true },
      ]);

      expect(mocks.mockCreateHttpTransport).not.toHaveBeenCalled();
    });

    it('connects enabled servers with valid hostnames', async () => {
      const overrides = [
        { name: 'test', url: 'https://example.com/mcp', transport: 'http' as const, enabled: true },
      ];

      await registry.connectRoomServers('test-room', overrides);

      expect(mocks.mockCreateHttpTransport).toHaveBeenCalledWith('https://example.com/mcp');
      expect(mocks.mockClient.connect).toHaveBeenCalled();
      expect(mocks.mockLogger.info).toHaveBeenCalledWith(
        'Room MCP servers connected',
        expect.objectContaining({ room: 'test-room', connected: 1 }),
      );
    });

    it('skips disabled servers', async () => {
      const overrides = [
        { name: 'disabled', url: 'https://example.com/mcp', transport: 'http' as const, enabled: false },
      ];

      await registry.connectRoomServers('test-room', overrides);

      expect(mocks.mockCreateHttpTransport).not.toHaveBeenCalled();
    });

    it('skips servers with hostnames not in MCP_ALLOWED_HOSTS', async () => {
      const overrides = [
        { name: 'blocked', url: 'https://evil.com/mcp', transport: 'http' as const, enabled: true },
      ];

      await registry.connectRoomServers('test-room', overrides);

      expect(mocks.mockCreateHttpTransport).not.toHaveBeenCalled();
      expect(mocks.mockLogger.warn).toHaveBeenCalledWith(
        'MCP user server hostname not allowed',
        expect.objectContaining({ room: 'test-room', server: 'blocked' }),
      );
    });

    it('rejects non-http/sse transports', async () => {
      const overrides = [
        { name: 'stdio', url: 'https://example.com/mcp', transport: 'stdio' as any, enabled: true },
      ];

      await registry.connectRoomServers('test-room', overrides);

      expect(mocks.mockCreateHttpTransport).not.toHaveBeenCalled();
      expect(mocks.mockLogger.warn).toHaveBeenCalledWith(
        'MCP user server transport not allowed',
        expect.objectContaining({ room: 'test-room', server: 'stdio', transport: 'stdio' }),
      );
    });

    it('respects max_user_servers limit', async () => {
      mocks.mockConfig.mcp.max_user_servers = 2;

      const overrides = [
        { name: 'server1', url: 'https://example.com/mcp', transport: 'http' as const, enabled: true },
        { name: 'server2', url: 'https://docs.example.com/mcp', transport: 'http' as const, enabled: true },
        { name: 'server3', url: 'https://example.com/mcp', transport: 'http' as const, enabled: true },
      ];

      await registry.connectRoomServers('test-room', overrides);

      expect(mocks.mockCreateHttpTransport).toHaveBeenCalledTimes(2);
      expect(mocks.mockLogger.warn).toHaveBeenCalledWith(
        'MCP user server limit reached',
        expect.objectContaining({ room: 'test-room', limit: 2 }),
      );
    });

    it('disconnects existing servers before reconnecting', async () => {
      const overrides = [
        { name: 'test', url: 'https://example.com/mcp', transport: 'http' as const, enabled: true },
      ];

      // First connect
      await registry.connectRoomServers('test-room', overrides);
      expect(mocks.mockClient.connect).toHaveBeenCalledTimes(1);

      // Reconnect
      await registry.connectRoomServers('test-room', overrides);
      expect(mocks.mockClient.close).toHaveBeenCalled();
      expect(mocks.mockClient.connect).toHaveBeenCalledTimes(2);
    });
  });

  describe('disconnectRoomServers', () => {
    it('disconnects all servers for a room', async () => {
      const overrides = [
        { name: 'test', url: 'https://example.com/mcp', transport: 'http' as const, enabled: true },
      ];

      await registry.connectRoomServers('test-room', overrides);
      await registry.disconnectRoomServers('test-room');

      expect(mocks.mockClient.close).toHaveBeenCalled();
      expect(mocks.mockLogger.info).toHaveBeenCalledWith(
        'Room MCP servers disconnected',
        { room: 'test-room' },
      );
    });

    it('does nothing when room has no servers', async () => {
      await registry.disconnectRoomServers('nonexistent-room');

      expect(mocks.mockClient.close).not.toHaveBeenCalled();
    });
  });

  describe('getRoomTools', () => {
    it('returns empty array when no servers connected', () => {
      const tools = registry.getRoomTools('test-room');
      expect(tools).toEqual([]);
    });

    it('returns tools from connected servers', async () => {
      mocks.mockClient.listTools.mockResolvedValue({
        tools: [
          { name: 'tool1', description: 'Test tool 1', inputSchema: {} },
          { name: 'tool2', description: 'Test tool 2', inputSchema: {} },
        ],
      });

      const overrides = [
        { name: 'test', url: 'https://example.com/mcp', transport: 'http' as const, enabled: true },
      ];

      await registry.connectRoomServers('test-room', overrides);
      const tools = registry.getRoomTools('test-room');

      expect(tools).toHaveLength(2);
      expect(tools[0].qualifiedName).toBe('test__tool1');
      expect(tools[1].qualifiedName).toBe('test__tool2');
    });
  });

  describe('addServerToRoom', () => {
    it('adds a valid server to room overrides', async () => {
      mocks.mockSupabase.single.mockResolvedValue({ data: { mcp_overrides: [] }, error: null });

      const override = {
        name: 'test-server',
        url: 'https://example.com/mcp',
        transport: 'http' as const,
        enabled: true,
      };

      const overrides = await registry.addServerToRoom('test-room', override);

      expect(overrides).toHaveLength(1);
      expect(overrides[0]).toEqual(override);
    });

    it('rejects servers when max limit reached', async () => {
      const existingOverrides = [
        { name: 's1', url: 'https://example.com/mcp', transport: 'http' as const, enabled: true },
        { name: 's2', url: 'https://example.com/mcp', transport: 'http' as const, enabled: true },
        { name: 's3', url: 'https://example.com/mcp', transport: 'http' as const, enabled: true },
      ];
      mocks.mockSupabase.single.mockResolvedValue({ data: { mcp_overrides: existingOverrides }, error: null });

      const newOverride = {
        name: 's4',
        url: 'https://example.com/mcp',
        transport: 'http' as const,
        enabled: true,
      };

      await expect(registry.addServerToRoom('test-room', newOverride)).rejects.toThrow(
        'Maximum 3 user servers allowed per room',
      );
    });

    it('rejects duplicate server names', async () => {
      const existingOverrides = [
        { name: 'existing', url: 'https://example.com/mcp', transport: 'http' as const, enabled: true },
      ];
      mocks.mockSupabase.single.mockResolvedValue({ data: { mcp_overrides: existingOverrides }, error: null });

      const newOverride = {
        name: 'existing',
        url: 'https://example.com/mcp',
        transport: 'http' as const,
        enabled: true,
      };

      await expect(registry.addServerToRoom('test-room', newOverride)).rejects.toThrow(
        'Server with name "existing" already exists',
      );
    });

    it('rejects stdio transport', async () => {
      mocks.mockSupabase.single.mockResolvedValue({ data: { mcp_overrides: [] }, error: null });

      const newOverride = {
        name: 'stdio-server',
        url: 'https://example.com/mcp',
        transport: 'stdio' as any,
        enabled: true,
      };

      await expect(registry.addServerToRoom('test-room', newOverride)).rejects.toThrow(
        'Only HTTP and SSE transports are allowed',
      );
    });

    it('rejects disallowed hostnames', async () => {
      mocks.mockSupabase.single.mockResolvedValue({ data: { mcp_overrides: [] }, error: null });

      const newOverride = {
        name: 'evil-server',
        url: 'https://evil.com/mcp',
        transport: 'http' as const,
        enabled: true,
      };

      await expect(registry.addServerToRoom('test-room', newOverride)).rejects.toThrow(
        'Hostname "evil.com" is not in MCP_ALLOWED_HOSTS',
      );
    });
  });

  describe('removeServerFromRoom', () => {
    it('removes a server from room overrides', async () => {
      const existingOverrides = [
        { name: 'to-remove', url: 'https://example.com/mcp', transport: 'http' as const, enabled: true },
        { name: 'to-keep', url: 'https://example.com/mcp', transport: 'http' as const, enabled: true },
      ];
      mocks.mockSupabase.single.mockResolvedValue({ data: { mcp_overrides: existingOverrides }, error: null });

      const overrides = await registry.removeServerFromRoom('test-room', 'to-remove');

      expect(overrides).toHaveLength(1);
      expect(overrides[0].name).toBe('to-keep');
    });

    it('throws when server not found', async () => {
      mocks.mockSupabase.single.mockResolvedValue({ data: { mcp_overrides: [] }, error: null });

      await expect(registry.removeServerFromRoom('test-room', 'nonexistent')).rejects.toThrow(
        'Server "nonexistent" not found',
      );
    });
  });

  describe('toggleServer', () => {
    it('toggles a server enabled state', async () => {
      const existingOverrides = [
        { name: 'test-server', url: 'https://example.com/mcp', transport: 'http' as const, enabled: true },
      ];
      mocks.mockSupabase.single.mockResolvedValue({ data: { mcp_overrides: existingOverrides }, error: null });

      const overrides = await registry.toggleServer('test-room', 'test-server', false);

      expect(overrides[0].enabled).toBe(false);
    });

    it('throws when server not found', async () => {
      mocks.mockSupabase.single.mockResolvedValue({ data: { mcp_overrides: [] }, error: null });

      await expect(registry.toggleServer('test-room', 'nonexistent', true)).rejects.toThrow(
        'Server "nonexistent" not found',
      );
    });
  });

  describe('getRoomStatus', () => {
    it('returns empty array when no servers connected', () => {
      const status = registry.getRoomStatus('test-room');
      expect(status).toEqual([]);
    });

    it('returns status for connected servers', async () => {
      mocks.mockClient.listTools.mockResolvedValue({
        tools: [{ name: 'tool1', description: 'Test tool', inputSchema: {} }],
      });

      const overrides = [
        { name: 'test', url: 'https://example.com/mcp', transport: 'http' as const, enabled: true },
      ];

      await registry.connectRoomServers('test-room', overrides);
      const status = registry.getRoomStatus('test-room');

      expect(status).toHaveLength(1);
      expect(status[0]).toEqual({
        name: 'test',
        url: 'https://example.com/mcp',
        transport: 'http',
        healthy: true,
        tool_count: 1,
      });
    });
  });

  describe('hasRoomServers', () => {
    it('returns false when no servers connected', () => {
      expect(registry.hasRoomServers('test-room')).toBe(false);
    });

    it('returns true when servers connected', async () => {
      const overrides = [
        { name: 'test', url: 'https://example.com/mcp', transport: 'http' as const, enabled: true },
      ];

      await registry.connectRoomServers('test-room', overrides);
      expect(registry.hasRoomServers('test-room')).toBe(true);
    });
  });

  describe('getRoomServerCount', () => {
    it('returns 0 when no servers connected', () => {
      expect(registry.getRoomServerCount('test-room')).toBe(0);
    });

    it('returns correct count when servers connected', async () => {
      const overrides = [
        { name: 's1', url: 'https://example.com/mcp', transport: 'http' as const, enabled: true },
        { name: 's2', url: 'https://docs.example.com/mcp', transport: 'http' as const, enabled: true },
      ];

      await registry.connectRoomServers('test-room', overrides);
      expect(registry.getRoomServerCount('test-room')).toBe(2);
    });
  });
});
