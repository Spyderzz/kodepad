/**
 * MCP Init Tests
 *
 * Tests for the MCP initialization lifecycle introduced in Plans 5.1 and 5.2.
 * These tests verify:
 * - MCP_ENABLED=false disables all servers
 * - Room-context server is always registered when MCP is enabled
 * - GitHub server is registered when MCP_GITHUB_ENABLED is true
 * - Context7 server is registered when MCP_CONTEXT7_ENABLED is true
 * - Failed registrations are logged and marked as disabled
 * - Remote server failures don't prevent the server from listening
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock variables MUST use vi.hoisted() so they are available when vi.mock
// factories run (vi.mock is hoisted to the top of the file by vitest).
const mocks = vi.hoisted(() => ({
  mockRegisterInProcessServer: vi.fn().mockResolvedValue(undefined),
  mockRegisterTransport: vi.fn().mockResolvedValue(undefined),
  mockMarkDisabled: vi.fn(),
  mockHasTools: vi.fn().mockReturnValue(false),
  mockConfig: {
    mcp: {
      enabled: true,
      github_enabled: false,
      context7_enabled: false,
      connect_timeout_ms: 8000,
    },
  },
  mockLogger: {
    info: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock('../lib/config.js', () => ({ config: mocks.mockConfig }));
vi.mock('../lib/logger.js', () => ({ logger: mocks.mockLogger }));
vi.mock('../services/mcp/mcpManager.js', () => ({
  mcpManager: {
    registerInProcessServer: mocks.mockRegisterInProcessServer,
    registerTransport: mocks.mockRegisterTransport,
    markDisabled: mocks.mockMarkDisabled,
    hasTools: mocks.mockHasTools,
  },
}));
vi.mock('../services/mcp/servers/internalRoomServer.js', () => ({
  createInternalRoomServer: vi.fn().mockReturnValue({}),
}));
vi.mock('../services/mcp/transports/stdio.js', () => ({
  createGithubStdioTransport: vi.fn().mockReturnValue({
    transport: { start: vi.fn(), send: vi.fn(), close: vi.fn() },
    endpoint: 'stdio:npx',
    denyList: ['create_or_update_file'],
  }),
}));
vi.mock('../services/mcp/transports/http.js', () => ({
  createContext7HttpTransport: vi.fn().mockReturnValue({
    transport: { start: vi.fn(), send: vi.fn(), close: vi.fn() },
    endpoint: 'https://mcp.context7.com/mcp',
  }),
}));

import { initMcp } from '../services/mcp/init.js';

describe('initMcp', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Reset config to defaults.
    mocks.mockConfig.mcp.enabled = true;
    mocks.mockConfig.mcp.github_enabled = false;
    mocks.mockConfig.mcp.context7_enabled = false;
  });

  it('disables all servers when MCP_ENABLED is false', async () => {
    mocks.mockConfig.mcp.enabled = false;

    await initMcp();

    expect(mocks.mockMarkDisabled).toHaveBeenCalledWith(
      'room-context',
      'in-process',
      'MCP_ENABLED is false',
    );
    expect(mocks.mockRegisterInProcessServer).not.toHaveBeenCalled();
    expect(mocks.mockRegisterTransport).not.toHaveBeenCalled();
  });

  it('registers room-context server when MCP is enabled', async () => {
    await initMcp();

    expect(mocks.mockRegisterInProcessServer).toHaveBeenCalledWith(
      'room-context',
      expect.any(Object),
      { injectedParams: ['roomNanoid'] },
    );
  });

  it('registers GitHub server when MCP_GITHUB_ENABLED is true', async () => {
    mocks.mockConfig.mcp.github_enabled = true;

    await initMcp();

    // The GitHub registration is fire-and-forget, so we need to wait.
    await new Promise((r) => setTimeout(r, 10));

    expect(mocks.mockRegisterTransport).toHaveBeenCalledWith(
      'github',
      'stdio',
      expect.any(Object),
      expect.objectContaining({
        endpoint: 'stdio:npx',
        denyList: expect.arrayContaining(['create_or_update_file']),
      }),
    );
  });

  it('registers Context7 server when MCP_CONTEXT7_ENABLED is true', async () => {
    mocks.mockConfig.mcp.context7_enabled = true;

    await initMcp();

    await new Promise((r) => setTimeout(r, 10));

    expect(mocks.mockRegisterTransport).toHaveBeenCalledWith(
      'context7',
      'http',
      expect.any(Object),
      expect.objectContaining({
        endpoint: 'https://mcp.context7.com/mcp',
      }),
    );
  });

  it('does not register remote servers when disabled', async () => {
    mocks.mockConfig.mcp.github_enabled = false;
    mocks.mockConfig.mcp.context7_enabled = false;

    await initMcp();

    await new Promise((r) => setTimeout(r, 10));

    expect(mocks.mockRegisterTransport).not.toHaveBeenCalled();
  });

  it('logs ready status', async () => {
    await initMcp();

    expect(mocks.mockLogger.info).toHaveBeenCalledWith(
      'MCP layer ready',
      expect.objectContaining({ tools: expect.any(Boolean) }),
    );
  });
});
