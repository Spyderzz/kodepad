/**
 * MCP initialization and lifecycle.
 *
 * Called once at startup when `config.mcp.enabled` is true. Registers the
 * in-process room-context server (always on) and, when configured, the
 * optional remote servers (GitHub, docs). All failures are logged and
 * swallowed: a broken MCP layer must not stop the server from listening.
 *
 * The orchestrator in `routes/ai.ts` reads `mcpManager.hasTools()` to decide
 * whether to offer tools at all — so a failed registration leaves the AI
 * routes behaving exactly as before.
 */
import { config } from '../../lib/config.js';
import { logger } from '../../lib/logger.js';
import { mcpManager } from './mcpManager.js';
import { HealthChecker } from './health.js';
import { createInternalRoomServer } from './servers/internalRoomServer.js';
import { createGithubStdioTransport } from './transports/stdio.js';
import { createContext7HttpTransport } from './transports/http.js';

/** Singleton health checker — started once at init, stopped at shutdown. */
let healthChecker: HealthChecker | null = null;

/**
 * Register the always-on in-process server that answers questions about the
 * room a request came from.
 */
async function registerRoomServer(): Promise<void> {
  const server = createInternalRoomServer();
  await mcpManager.registerInProcessServer(
    'room-context',
    server,
    { injectedParams: ['roomNanoid'] },
  );
}

/**
 * Register the optional stdio GitHub tool server. Off by default. Given only
 * `GITHUB_TOKEN` — no Supabase, Clerk, or model keys reach the subprocess.
 * Write tools are hidden via the deny list for a read-only posture.
 *
 * A `transportFactory` is stored so the health checker can reconnect
 * the server if it goes down after startup.
 */
async function registerGithubServer(): Promise<void> {
  const { transport, endpoint, denyList } = createGithubStdioTransport();
  await mcpManager.registerTransport('github', 'stdio', transport, {
    endpoint,
    denyList,
    transportFactory: () => createGithubStdioTransport().transport,
  });
}

/**
 * Register the optional Context7 docs server over Streamable HTTP. Off by
 * default. The endpoint URL is configurable so an instance can point at a
 * self-hosted docs MCP. Falls back to SSE for older servers.
 *
 * A `transportFactory` is stored so the health checker can reconnect
 * the server if it goes down after startup.
 */
async function registerContext7Server(): Promise<void> {
  const { transport, endpoint } = createContext7HttpTransport();
  await mcpManager.registerTransport('context7', 'http', transport, {
    endpoint,
    transportFactory: () => createContext7HttpTransport().transport,
  });
}

/**
 * Initialize the MCP layer. Returns immediately — in-process servers connect
 * synchronously enough that `await` is kept for ordering, but remote servers
 * are fire-and-forget (their handshake timeouts are paid in the background).
 */
export async function initMcp(): Promise<void> {
  if (!config.mcp.enabled) {
    mcpManager.markDisabled('room-context', 'in-process', 'MCP_ENABLED is false');
    logger.info('MCP layer disabled — AI routes behave as before');
    return;
  }

  try {
    await registerRoomServer();
  } catch (err) {
    // An in-process server should never reject on construction — but if it does,
    // the failure must not prevent the server from listening.
    const msg = (err as Error).message;
    logger.warn('MCP: room-context server failed to register', { error: msg });
    mcpManager.markDisabled('room-context', 'in-process', msg);
  }

  if (config.mcp.github_enabled) {
    void registerGithubServer();
  }
  if (config.mcp.context7_enabled) {
    void registerContext7Server();
  }

  // Start periodic health checks for remote servers (if enabled).
  // Health checks run in the background and never block user requests.
  if (config.mcp.health_check_interval_ms > 0) {
    healthChecker = new HealthChecker(mcpManager);
    healthChecker.start();
  }

  logger.info('MCP layer ready', { tools: mcpManager.hasTools() });
}

export { mcpManager };
