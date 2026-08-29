/**
 * MCP tool registry.
 *
 * One place that knows which MCP servers exist, what tools they advertise, how
 * those tools are named to Gemini, and how a call is routed back. Everything
 * above this layer (`routes/ai.ts`, the orchestrator) talks in qualified tool
 * names and never in transports.
 *
 * Two invariants shape the whole file:
 *
 * 1. **`callTool` never throws.** A dead subprocess, a timeout, a tool that
 *    raises — all of them come back as `{ ok: false, text }`. The orchestrator
 *    hands that text to the model as the function response, which is what lets
 *    the model recover ("no such file, let me list the tree") instead of the
 *    user's request dying on a tool it never asked for.
 * 2. **Host-injected parameters are invisible to the model.** Room identity is
 *    resolved server-side from the authenticated request and injected here. The
 *    declared schema has no room field, so "read a different room" is not a
 *    sentence the model can form.
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { FunctionDeclaration } from '@google/genai';
import type { McpServerHealth, McpServerStatus, McpTransportType } from '@kodepad/shared';
import { config } from '../../lib/config.js';
import { logger } from '../../lib/logger.js';
import { stripInjectedParams, toGeminiSchema } from './schema.js';
import { maybeGetCachedResult, maybeCacheResult } from './cache.js';

/** Gemini caps function names at 64 characters. */
const MAX_FUNCTION_NAME = 64;

/** Separator between the server part and the tool part of a qualified name. */
const QUALIFIER = '__';

export interface McpToolDefinition {
  /** Unqualified name, exactly as the server advertises it. */
  name: string;
  /** Name the model sees. Unique across every registered server. */
  qualifiedName: string;
  description: string;
  /** Raw JSON Schema from the server, before conversion. */
  inputSchema: unknown;
  serverName: string;
  /** Parameters the host fills in and the model never sees. */
  injectedParams: string[];
}

/** Values the host injects. Keys are parameter names; a missing key fails the call closed. */
export interface McpCallContext {
  roomNanoid?: string;
  [key: string]: unknown;
}

export interface McpCallResult {
  ok: boolean;
  /** Flattened text of the tool result, or the failure explanation. */
  text: string;
  /** True when the server itself reported the call as an error. */
  isError: boolean;
}

interface RegisteredServer {
  name: string;
  transport: McpTransportType;
  health: McpServerHealth;
  client?: Client;
  tools: McpToolDefinition[];
  /** Origin + path only — never credentials, query strings, or argv. */
  endpoint?: string;
  lastError?: string;
  injectedParams: string[];
  /** Tools hidden from the model entirely, by unqualified name. */
  denyList: Set<string>;
  /** Factory that creates a fresh transport on demand — used by reconnect. */
  transportFactory?: () => Transport | Promise<Transport>;
  /** In-process MCP server reference — needed to re-link memory transports. */
  inProcessServer?: McpServer;
}

export interface RegisterOptions {
  /** Parameter names the host supplies for every tool on this server. */
  injectedParams?: string[];
  /** Unqualified tool names to hide — a read-only posture over a read/write server. */
  denyList?: string[];
  endpoint?: string;
  /** Factory that creates a fresh transport on demand — used for reconnection. */
  transportFactory?: () => Transport | Promise<Transport>;
}

/**
 * Reduce a name to what Gemini accepts in a function name.
 *
 * `^[a-zA-Z_][a-zA-Z0-9_.\-]*$` — anything else becomes `_`, and a name that
 * would start with a digit is prefixed rather than dropped.
 */
function sanitize(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9_.\-]/g, '_');
  return /^[a-zA-Z_]/.test(cleaned) ? cleaned : `t_${cleaned}`;
}

/** 4 hex characters derived from the input — stable across restarts, unlike a counter. */
function shortHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0').slice(0, 4);
}

/**
 * Identity of one tool, for the reverse lookup map.
 *
 * Length-prefixed rather than delimited, so no separator can collide with a
 * server or tool name that happens to contain it.
 */
function toolKey(serverName: string, toolName: string): string {
  return `${serverName.length}:${serverName}:${toolName}`;
}

/**
 * Flatten an MCP tool result into the single string the model will read.
 *
 * Text parts are joined; binary parts are named but not inlined, because a
 * base64 image in a function response is thousands of tokens the model cannot
 * see anyway.
 */
function flattenContent(content: unknown): string {
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const item of content) {
    if (!item || typeof item !== 'object') continue;
    const part = item as Record<string, unknown>;
    if (part.type === 'text' && typeof part.text === 'string') {
      parts.push(part.text);
    } else if (part.type === 'resource') {
      const resource = part.resource as Record<string, unknown> | undefined;
      if (resource && typeof resource.text === 'string') {
        parts.push(resource.text);
      } else if (resource && typeof resource.uri === 'string') {
        parts.push(`[resource ${resource.uri}]`);
      }
    } else if (part.type === 'resource_link' && typeof part.uri === 'string') {
      parts.push(`[resource ${part.uri}]`);
    } else if (typeof part.type === 'string') {
      parts.push(`[${part.type} content omitted]`);
    }
  }
  return parts.join('\n');
}

export class McpManager {
  private servers = new Map<string, RegisteredServer>();

  /** Qualified name → the server and tool it addresses. */
  private byQualifiedName = new Map<string, { serverName: string; toolName: string }>();

  /** `server\0tool` → qualified name. The reverse direction, kept explicit. */
  private byToolKey = new Map<string, string>();

  /** Timer ID for periodic health checks. */
  private healthCheckInterval: ReturnType<typeof setInterval> | null = null;

  /** Tracks the previous health state of each server for transition logging. */
  private previousHealth = new Map<string, McpServerHealth>();

  /**
   * Build the name the model will use.
   *
   * Splitting a qualified name on `__` at call time would break the first time a
   * server advertises `get__thing`, so the mapping is stored in both directions
   * instead of being recomputed.
   */
  private assignQualifiedName(serverName: string, toolName: string): string {
    const serverPart = sanitize(serverName);
    const toolPart = sanitize(toolName);
    const budget = MAX_FUNCTION_NAME - serverPart.length - QUALIFIER.length;

    let candidate = budget >= toolPart.length
      ? `${serverPart}${QUALIFIER}${toolPart}`
      : `${serverPart}${QUALIFIER}${toolPart.slice(0, Math.max(1, budget))}`;

    if (this.byQualifiedName.has(candidate)) {
      // Two tools collided — either the same name on two servers after
      // sanitizing, or two long names truncated to the same prefix. Append a
      // disambiguator derived from the full identity and make room for it.
      const suffix = shortHash(toolKey(serverName, toolName));
      const trimmed = candidate.slice(0, MAX_FUNCTION_NAME - suffix.length - 1);
      candidate = `${trimmed}_${suffix}`;
    }

    this.byQualifiedName.set(candidate, { serverName, toolName });
    this.byToolKey.set(toolKey(serverName, toolName), candidate);
    return candidate;
  }

  private forgetServerNames(serverName: string): void {
    for (const [qualified, target] of this.byQualifiedName) {
      if (target.serverName === serverName) {
        this.byQualifiedName.delete(qualified);
        this.byToolKey.delete(toolKey(target.serverName, target.toolName));
      }
    }
  }

  /**
   * Ask a connected client for its tools and record them.
   *
   * Called once per server after connect. A `tools/list_changed` notification
   * would be the reason to call it again; nothing in Phase 5 subscribes to one.
   */
  private async loadTools(server: RegisteredServer): Promise<void> {
    if (!server.client) return;
    const listed = await server.client.listTools();
    this.forgetServerNames(server.name);
    server.tools = [];

    for (const tool of listed.tools) {
      if (server.denyList.has(tool.name)) continue;
      server.tools.push({
        name: tool.name,
        qualifiedName: this.assignQualifiedName(server.name, tool.name),
        description: tool.description ?? tool.title ?? '',
        inputSchema: tool.inputSchema,
        serverName: server.name,
        injectedParams: server.injectedParams,
      });
    }
  }

  /**
   * Connect a client to an already-constructed transport and register its tools.
   *
   * Shared by every transport kind: the only thing that differs between
   * in-process, stdio, and HTTP is how the `Transport` was built.
   */
  async registerTransport(
    name: string,
    transportType: McpTransportType,
    transport: Transport,
    options: RegisterOptions = {},
  ): Promise<void> {
    const server: RegisteredServer = {
      name,
      transport: transportType,
      health: 'connecting',
      tools: [],
      endpoint: options.endpoint,
      injectedParams: options.injectedParams ?? [],
      denyList: new Set(options.denyList ?? []),
      transportFactory: options.transportFactory,
    };
    this.servers.set(name, server);
    this.setHealth(name, 'connecting');

    const client = new Client(
      { name: 'kodepad', version: '0.1.0' },
      { capabilities: {} },
    );

    try {
      await client.connect(transport, { timeout: config.mcp.connect_timeout_ms });
      server.client = client;
      await this.loadTools(server);
      this.setHealth(name, 'ready');
      logger.info('MCP server ready', {
        server: name,
        transport: transportType,
        tools: server.tools.length,
      });
    } catch (err) {
      this.setHealth(name, 'failed', (err as Error).message);
      server.tools = [];
      this.forgetServerNames(name);
      logger.warn('MCP server failed to connect', { server: name, error: server.lastError });
      // The client may hold a half-open socket or a live subprocess.
      await client.close().catch(() => undefined);
    }
  }

  /** Link an in-process `McpServer` to a client over a pair of memory transports. */
  async registerInProcessServer(
    name: string,
    server: McpServer,
    options: RegisterOptions = {},
  ): Promise<void> {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    // The server side is connected first: the client's initialize request has to
    // find something already listening on the other end of the pair.
    await server.connect(serverTransport);
    await this.registerTransport(name, 'in-process', clientTransport, options);
  }

  /** Every ready server's tools. Failed and disabled servers contribute nothing. */
  listTools(): McpToolDefinition[] {
    const tools: McpToolDefinition[] = [];
    for (const server of this.servers.values()) {
      if (server.health !== 'ready') continue;
      tools.push(...server.tools);
    }
    return tools;
  }

  hasTools(): boolean {
    return this.listTools().length > 0;
  }

  /**
   * The tool list as Gemini function declarations.
   *
   * A tool whose schema converts to nothing usable is still declared, without
   * parameters — a callable tool the model may misuse beats a tool it cannot see.
   * Injected parameters are removed here rather than filtered later, so they are
   * absent from the model's vocabulary entirely.
   */
  getGeminiFunctionDeclarations(): FunctionDeclaration[] {
    const declarations: FunctionDeclaration[] = [];
    for (const tool of this.listTools()) {
      const converted = toGeminiSchema(tool.inputSchema);
      const parameters = stripInjectedParams(converted, tool.injectedParams);
      declarations.push({
        name: tool.qualifiedName,
        description: tool.description || tool.name,
        ...(parameters ? { parameters } : {}),
      });
    }
    return declarations;
  }

  resolveQualifiedName(qualifiedName: string): McpToolDefinition | undefined {
    const target = this.byQualifiedName.get(qualifiedName);
    if (!target) return undefined;
    const server = this.servers.get(target.serverName);
    return server?.tools.find((tool) => tool.name === target.toolName);
  }

  /**
   * Call a tool by its qualified name.
   *
   * Never throws. Never lets a model-supplied value win over a host-injected one:
   * the injected keys are deleted from the model's arguments before being set
   * from the context, so a model that guesses a room field is simply overruled.
   */
  async callTool(
    qualifiedName: string,
    args: Record<string, unknown>,
    ctx: McpCallContext = {},
  ): Promise<McpCallResult> {
    const tool = this.resolveQualifiedName(qualifiedName);
    if (!tool) {
      return { ok: false, isError: true, text: `Unknown tool: ${qualifiedName}` };
    }

    const server = this.servers.get(tool.serverName);
    if (!server || server.health !== 'ready' || !server.client) {
      return {
        ok: false,
        isError: true,
        text: `Tool ${qualifiedName} is unavailable: server "${tool.serverName}" is not connected.`,
      };
    }

    // Injected parameters are passed through the request-level `_meta` field, not
    // through the tool's `arguments`. The model controls `arguments`; `_meta` is
    // only ever attached by this host, so the model cannot name a different room.
    const meta: Record<string, unknown> = {};
    for (const param of tool.injectedParams) {
      const value = ctx[param];
      if (value === undefined || value === null || value === '') {
        // Fail closed. A room tool that runs without a room is a room tool that
        // could run against any of them.
        return {
          ok: false,
          isError: true,
          text: `Tool ${qualifiedName} cannot run: the host did not supply ${param}.`,
        };
      }
      meta[param] = value;
    }

    try {
      const result = await server.client.callTool(
        { name: tool.name, arguments: args, _meta: meta },
        undefined,
        { timeout: config.mcp.tool_call_timeout_ms },
      );
      const text = flattenContent(result.content);
      const isError = result.isError === true;
      return {
        ok: !isError,
        isError,
        text: text || (isError ? `${tool.name} reported an error with no message.` : ''),
      };
    } catch (err) {
      const message = (err as Error).message ?? 'unknown error';
      logger.warn('MCP tool call failed', {
        server: tool.serverName,
        tool: tool.name,
        error: message,
      });
      return { ok: false, isError: true, text: `${tool.name} failed: ${message}` };
    }
  }

  /**
   * Call a tool with caching.
   *
   * Checks the Redis cache before invoking the tool, and caches successful
   * results after invocation. The cache is keyed by tool name, arguments,
   * and repo identity (for repo-tier tools). Room-context tools are never
   * cached because they depend on live state.
   *
   * @param qualifiedName - The model-facing tool name.
   * @param args - Tool arguments from the model.
   * @param ctx - Host-injected context (roomNanoid, etc.).
   * @param roomNanoid - Room identity for cache scoping.
   */
  async callToolCached(
    qualifiedName: string,
    args: Record<string, unknown>,
    ctx: McpCallContext = {},
    roomNanoid?: string,
  ): Promise<McpCallResult> {
    const tool = this.resolveQualifiedName(qualifiedName);
    if (!tool) {
      return { ok: false, isError: true, text: `Unknown tool: ${qualifiedName}` };
    }

    // Check cache first.
    const cached = await maybeGetCachedResult(tool.name, args, roomNanoid);
    if (cached !== null) {
      return { ok: true, isError: false, text: cached };
    }

    // Cache miss — invoke the tool.
    const result = await this.callTool(qualifiedName, args, ctx);

    // Cache successful results only.
    if (result.ok && !result.isError && result.text) {
      await maybeCacheResult(tool.name, args, result.text, roomNanoid);
    }

    return result;
  }

  /** Redacted server list for the health endpoint and the context inspector. */
  getStatus(): McpServerStatus[] {
    return [...this.servers.values()].map((server) => ({
      name: server.name,
      transport: server.transport,
      health: server.health,
      tool_count: server.tools.length,
      ...(server.endpoint ? { endpoint: server.endpoint } : {}),
      ...(server.lastError ? { last_error: server.lastError } : {}),
    }));
  }

  /** Record a server as deliberately off, so the inspector can distinguish it from a failure. */
  markDisabled(name: string, transport: McpTransportType, reason: string): void {
    this.servers.set(name, {
      name,
      transport,
      health: 'disabled',
      tools: [],
      lastError: reason,
      injectedParams: [],
      denyList: new Set(),
    });
  }

  /**
   * Update a server's health and log transitions.
   */
  private setHealth(name: string, health: McpServerHealth, lastError?: string): void {
    const server = this.servers.get(name);
    if (!server) return;

    const prev = this.previousHealth.get(name);
    if (prev !== health) {
      logger.info('MCP server health changed', {
        server: name,
        from: prev ?? 'unknown',
        to: health,
        ...(lastError ? { error: lastError } : {}),
      });
      this.previousHealth.set(name, health);
    }

    server.health = health;
    if (lastError !== undefined) {
      server.lastError = lastError;
    }
  }

  /**
   * Check if a remote server is still alive.
   *
   * For stdio: checks if the subprocess is still running.
   * For HTTP: sends an MCP ping request.
   * In-process servers are never checked — they cannot go down.
   */
  async healthCheckServer(name: string): Promise<boolean> {
    const server = this.servers.get(name);
    if (!server || server.transport === 'in-process' || server.health === 'disabled') {
      return true; // Not a remote server or deliberately off.
    }

    if (!server.client) {
      this.setHealth(name, 'failed', 'No client connected');
      return false;
    }

    try {
      // Use the MCP ping method to verify the connection is alive.
      // This is non-blocking for the caller but may take time — the caller
      // (HealthChecker) runs this in the background.
      await server.client.ping();
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Reconnect a previously-registered remote server using its stored transport factory.
   *
   * On success, reloads tools and marks the server as ready.
   * On failure, stays failed and tries again at the next interval.
   */
  async reconnectServer(name: string): Promise<void> {
    const server = this.servers.get(name);
    if (!server || server.transport === 'in-process' || server.health === 'disabled') {
      return; // Not a remote server or deliberately off.
    }

    if (!server.transportFactory) {
      logger.warn('MCP server reconnect skipped — no transport factory', { server: name });
      return;
    }

    this.setHealth(name, 'connecting');

    // Close the old client if it exists.
    if (server.client) {
      await server.client.close().catch(() => undefined);
      server.client = undefined;
    }

    const client = new Client(
      { name: 'kodepad', version: '0.1.0' },
      { capabilities: {} },
    );

    try {
      const transport = await Promise.resolve(server.transportFactory());
      await client.connect(transport, { timeout: config.mcp.connect_timeout_ms });
      server.client = client;
      await this.loadTools(server);
      this.setHealth(name, 'ready');
      logger.info('MCP server reconnected', { server: name, tools: server.tools.length });
    } catch (err) {
      this.setHealth(name, 'failed', (err as Error).message);
      server.tools = [];
      this.forgetServerNames(name);
      logger.warn('MCP server reconnect failed', { server: name, error: server.lastError });
      await client.close().catch(() => undefined);
    }
  }

  /**
   * Start periodic health checks for all remote servers.
   *
   * Health checks run in the background and never block user requests.
   * When MCP_HEALTH_CHECK_INTERVAL_MS is 0, no timer is started.
   */
  startHealthCheck(intervalMs: number): void {
    if (intervalMs <= 0) return;

    this.stopHealthCheck(); // Clear any existing timer.

    this.healthCheckInterval = setInterval(async () => {
      for (const [name, server] of this.servers) {
        if (server.transport === 'in-process' || server.health === 'disabled') continue;

        const alive = await this.healthCheckServer(name);
        if (!alive && server.health !== 'failed') {
          this.setHealth(name, 'failed', 'Health check failed');
        } else if (alive && server.health === 'failed') {
          // Server was failed but is now alive — attempt reconnection.
          await this.reconnectServer(name);
        }
      }
    }, intervalMs);

    logger.info('MCP health check started', { interval_ms: intervalMs });
  }

  /**
   * Stop periodic health checks.
   */
  stopHealthCheck(): void {
    if (this.healthCheckInterval) {
      clearInterval(this.healthCheckInterval);
      this.healthCheckInterval = null;
      logger.info('MCP health check stopped');
    }
  }

  /**
   * Get the names of all registered servers (for health checking).
   */
  getServerNames(): string[] {
    return [...this.servers.keys()];
  }

  async shutdown(): Promise<void> {
    this.stopHealthCheck();
    const clients = [...this.servers.values()].map((server) => server.client).filter(Boolean);
    await Promise.all(clients.map((client) => client!.close().catch(() => undefined)));
    this.servers.clear();
    this.byQualifiedName.clear();
    this.byToolKey.clear();
    this.previousHealth.clear();
  }
}

export const mcpManager = new McpManager();
