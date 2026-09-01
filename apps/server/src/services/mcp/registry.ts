/**
 * Room-level MCP Server Registry (Phase 5.8)
 *
 * Manages user-registered MCP servers per room. Room owners can register
 * HTTP/SSE MCP servers that are scoped to their room. The servers are
 * connected when users join the room and disconnected when the room empties.
 *
 * Security invariants:
 * - Only HTTP/SSE transports allowed; stdio rejected at API level
 * - MCP_ALLOWED_HOSTS restricts which hostnames can be connected to
 * - No Kodepad credentials reach user-registered servers
 * - Connections are tied to room occupancy
 * - Max MCP_MAX_USER_SERVERS per room
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { FunctionDeclaration } from '@google/genai';
import type { RoomMcpOverride, McpRegistryStatus } from '@kodepad/shared';
import { config } from '../../lib/config.js';
import { logger } from '../../lib/logger.js';
import { stripInjectedParams, toGeminiSchema } from './schema.js';
import { createHttpTransport } from './transports/http.js';
import { mcpManager, type McpToolDefinition } from './mcpManager.js';
import { supabase } from '../supabase.js';

/** Gemini caps function names at 64 characters. */
const MAX_FUNCTION_NAME = 64;

/** Separator between the server part and the tool part of a qualified name. */
const QUALIFIER = '__';

interface RoomServerState {
  client: Client;
  tools: McpToolDefinition[];
  override: RoomMcpOverride;
  connectedAt: Date;
}

/**
 * Validate that a hostname is in the MCP_ALLOWED_HOSTS allowlist.
 *
 * @param url - The URL to validate.
 * @returns true if the hostname is allowed, false otherwise.
 */
function isHostnameAllowed(url: string): boolean {
  const allowed = config.mcp.allowed_hosts;
  // Empty allowlist means no connections allowed
  if (!allowed || allowed.length === 0) {
    return false;
  }

  try {
    const parsed = new URL(url);
    return allowed.includes(parsed.hostname);
  } catch {
    return false;
  }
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

export class RoomMcpRegistry {
  /**
   * Map of roomNanoid → Map<serverName, RoomServerState>.
   * Tracks all connected room-specific MCP servers.
   */
  private rooms = new Map<string, Map<string, RoomServerState>>();

  /**
   * Connect all enabled MCP servers for a room.
   *
   * Called when users join a room. Validates config and hostnames,
   * then connects each server and registers its tools.
   *
   * @param nanoid - Room nanoid.
   * @param overrides - List of MCP server overrides from the database.
   */
  async connectRoomServers(
    nanoid: string,
    overrides: RoomMcpOverride[],
  ): Promise<void> {
    if (!config.mcp.allow_user_servers) {
      return;
    }

    if (!config.mcp.enabled) {
      return;
    }

    // Disconnect any existing servers for this room first
    await this.disconnectRoomServers(nanoid);

    const serverMap = new Map<string, RoomServerState>();

    for (const override of overrides) {
      if (!override.enabled) {
        continue;
      }

      // Validate server count
      if (serverMap.size >= config.mcp.max_user_servers) {
        logger.warn('MCP user server limit reached', {
          room: nanoid,
          limit: config.mcp.max_user_servers,
        });
        break;
      }

      // Validate hostname
      if (!isHostnameAllowed(override.url)) {
        logger.warn('MCP user server hostname not allowed', {
          room: nanoid,
          server: override.name,
          hostname: new URL(override.url).hostname,
        });
        continue;
      }

      // Validate transport type
      if (override.transport !== 'http' && override.transport !== 'sse') {
        logger.warn('MCP user server transport not allowed', {
          room: nanoid,
          server: override.name,
          transport: override.transport,
        });
        continue;
      }

      try {
        const serverState = await this.connectServer(nanoid, override);
        serverMap.set(override.name, serverState);
      } catch (err) {
        logger.warn('MCP user server connection failed', {
          room: nanoid,
          server: override.name,
          error: (err as Error).message,
        });
      }
    }

    this.rooms.set(nanoid, serverMap);

    if (serverMap.size > 0) {
      logger.info('Room MCP servers connected', {
        room: nanoid,
        connected: serverMap.size,
        total: overrides.filter((o) => o.enabled).length,
      });
    }
  }

  /**
   * Connect a single MCP server.
   */
  private async connectServer(
    nanoid: string,
    override: RoomMcpOverride,
  ): Promise<RoomServerState> {
    const { transport, endpoint } = createHttpTransport(override.url);
    const client = new Client(
      { name: 'kodepad', version: '0.1.0' },
      { capabilities: {} },
    );

    await client.connect(transport, { timeout: config.mcp.connect_timeout_ms });

    const listed = await client.listTools();
    const tools: McpToolDefinition[] = [];

    for (const tool of listed.tools) {
      const serverPart = sanitize(override.name);
      const toolPart = sanitize(tool.name);
      const budget = MAX_FUNCTION_NAME - serverPart.length - QUALIFIER.length;

      let qualifiedName =
        budget >= toolPart.length
          ? `${serverPart}${QUALIFIER}${toolPart}`
          : `${serverPart}${QUALIFIER}${toolPart.slice(0, Math.max(1, budget))}`;

      tools.push({
        name: tool.name,
        qualifiedName,
        description: tool.description ?? tool.title ?? '',
        inputSchema: tool.inputSchema,
        serverName: override.name,
        injectedParams: [], // User servers don't get injected params
      });
    }

    logger.info('MCP user server connected', {
      room: nanoid,
      server: override.name,
      tools: tools.length,
      endpoint,
    });

    return {
      client,
      tools,
      override,
      connectedAt: new Date(),
    };
  }

  /**
   * Disconnect all MCP servers for a room.
   *
   * Called when the room empties (last occupant leaves).
   *
   * @param nanoid - Room nanoid.
   */
  async disconnectRoomServers(nanoid: string): Promise<void> {
    const serverMap = this.rooms.get(nanoid);
    if (!serverMap) {
      return;
    }

    for (const [name, state] of serverMap) {
      try {
        await state.client.close();
        logger.debug('MCP user server disconnected', {
          room: nanoid,
          server: name,
        });
      } catch (err) {
        logger.warn('MCP user server disconnect failed', {
          room: nanoid,
          server: name,
          error: (err as Error).message,
        });
      }
    }

    this.rooms.delete(nanoid);
    logger.info('Room MCP servers disconnected', { room: nanoid });
  }

  /**
   * Get all tools for a room, combining global and room-specific tools.
   *
   * @param nanoid - Room nanoid.
   * @returns Combined tool declarations for the room.
   */
  getRoomTools(nanoid: string): McpToolDefinition[] {
    const serverMap = this.rooms.get(nanoid);
    if (!serverMap) {
      return [];
    }

    const tools: McpToolDefinition[] = [];
    for (const state of serverMap.values()) {
      tools.push(...state.tools);
    }
    return tools;
  }

  /**
   * Get Gemini function declarations for room-specific tools.
   *
   * @param nanoid - Room nanoid.
   * @returns Function declarations for Gemini.
   */
  getRoomDeclarations(nanoid: string): FunctionDeclaration[] {
    const tools = this.getRoomTools(nanoid);
    const declarations: FunctionDeclaration[] = [];

    for (const tool of tools) {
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

  /**
   * Call a tool on a room's user-registered server.
   *
   * @param nanoid - Room nanoid.
   * @param qualifiedName - Qualified tool name.
   * @param args - Tool arguments.
   * @returns Tool call result.
   */
  async callRoomTool(
    nanoid: string,
    qualifiedName: string,
    args: Record<string, unknown>,
  ): Promise<{ ok: boolean; isError: boolean; text: string }> {
    const serverMap = this.rooms.get(nanoid);
    if (!serverMap) {
      return { ok: false, isError: true, text: 'No user servers connected to this room' };
    }

    // Find the tool across all servers
    for (const [serverName, state] of serverMap) {
      const tool = state.tools.find((t) => t.qualifiedName === qualifiedName);
      if (!tool) continue;

      try {
        const result = await state.client.callTool(
          { name: tool.name, arguments: args },
          undefined,
          { timeout: config.mcp.tool_call_timeout_ms },
        );

        // Flatten content
        const text = this.flattenContent(result.content);
        const isError = result.isError === true;

        return {
          ok: !isError,
          isError,
          text: text || (isError ? `${tool.name} reported an error with no message.` : ''),
        };
      } catch (err) {
        return {
          ok: false,
          isError: true,
          text: `${tool.name} failed: ${(err as Error).message ?? 'unknown error'}`,
        };
      }
    }

    return { ok: false, isError: true, text: `Unknown tool: ${qualifiedName}` };
  }

  /**
   * Flatten an MCP tool result into a single string.
   */
  private flattenContent(content: unknown): string {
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

  /**
   * Get the status of room-specific MCP servers.
   *
   * @param nanoid - Room nanoid.
   * @returns Server status for each room server.
   */
  getRoomStatus(nanoid: string): McpRegistryStatus['room_servers'] {
    const serverMap = this.rooms.get(nanoid);
    if (!serverMap) {
      return [];
    }

    return Array.from(serverMap.entries()).map(([name, state]) => ({
      name,
      url: state.override.url,
      transport: state.override.transport,
      healthy: true, // If it's in the map, it connected successfully
      tool_count: state.tools.length,
    }));
  }

  /**
   * Get registry status including limits.
   *
   * @param nanoid - Room nanoid.
   * @returns Full registry status.
   */
  getRegistryStatus(nanoid: string): McpRegistryStatus {
    return {
      room_servers: this.getRoomStatus(nanoid),
      limits: {
        max_servers: config.mcp.max_user_servers,
        allowed_hosts: config.mcp.allowed_hosts,
      },
    };
  }

  /**
   * Check if a room has user-registered servers.
   *
   * @param nanoid - Room nanoid.
   * @returns true if the room has connected servers.
   */
  hasRoomServers(nanoid: string): boolean {
    const serverMap = this.rooms.get(nanoid);
    return serverMap ? serverMap.size > 0 : false;
  }

  /**
   * Get the number of connected servers for a room.
   *
   * @param nanoid - Room nanoid.
   * @returns Number of connected servers.
   */
  getRoomServerCount(nanoid: string): number {
    const serverMap = this.rooms.get(nanoid);
    return serverMap ? serverMap.size : 0;
  }

  /**
   * Load MCP overrides from the database for a room.
   *
   * @param nanoid - Room nanoid.
   * @returns Array of MCP overrides.
   */
  async loadRoomOverrides(nanoid: string): Promise<RoomMcpOverride[]> {
    const { data, error } = await supabase
      .from('rooms')
      .select('mcp_overrides')
      .eq('nanoid', nanoid)
      .single();

    if (error) {
      logger.warn('Failed to load MCP overrides', { room: nanoid, error: error.message });
      return [];
    }

    return (data?.mcp_overrides as RoomMcpOverride[]) ?? [];
  }

  /**
   * Save MCP overrides to the database for a room.
   *
   * @param nanoid - Room nanoid.
   * @param overrides - Array of MCP overrides to save.
   */
  async saveRoomOverrides(
    nanoid: string,
    overrides: RoomMcpOverride[],
  ): Promise<void> {
    const { error } = await supabase
      .from('rooms')
      .update({ mcp_overrides: overrides })
      .eq('nanoid', nanoid);

    if (error) {
      logger.error('Failed to save MCP overrides', { room: nanoid, error: error.message });
      throw new Error(`Failed to save MCP overrides: ${error.message}`);
    }
  }

  /**
   * Add a server to a room's MCP overrides.
   *
   * @param nanoid - Room nanoid.
   * @param override - Server override to add.
   * @returns Updated overrides list.
   */
  async addServerToRoom(
    nanoid: string,
    override: RoomMcpOverride,
  ): Promise<RoomMcpOverride[]> {
    const overrides = await this.loadRoomOverrides(nanoid);

    // Check max servers
    if (overrides.length >= config.mcp.max_user_servers) {
      throw Object.assign(
        new Error(`Maximum ${config.mcp.max_user_servers} user servers allowed per room`),
        { statusCode: 400, code: 'MAX_SERVERS_REACHED' },
      );
    }

    // Check for duplicate name
    if (overrides.some((o) => o.name === override.name)) {
      throw Object.assign(
        new Error(`Server with name "${override.name}" already exists`),
        { statusCode: 400, code: 'DUPLICATE_SERVER_NAME' },
      );
    }

    // Validate transport
    if (override.transport !== 'http' && override.transport !== 'sse') {
      throw Object.assign(
        new Error('Only HTTP and SSE transports are allowed for user-registered servers'),
        { statusCode: 400, code: 'INVALID_TRANSPORT' },
      );
    }

    // Validate hostname
    if (!isHostnameAllowed(override.url)) {
      throw Object.assign(
        new Error(`Hostname "${new URL(override.url).hostname}" is not in MCP_ALLOWED_HOSTS`),
        { statusCode: 400, code: 'HOSTNAME_NOT_ALLOWED' },
      );
    }

    overrides.push(override);
    await this.saveRoomOverrides(nanoid, overrides);
    return overrides;
  }

  /**
   * Remove a server from a room's MCP overrides.
   *
   * @param nanoid - Room nanoid.
   * @param serverName - Name of the server to remove.
   * @returns Updated overrides list.
   */
  async removeServerFromRoom(
    nanoid: string,
    serverName: string,
  ): Promise<RoomMcpOverride[]> {
    const overrides = await this.loadRoomOverrides(nanoid);
    const index = overrides.findIndex((o) => o.name === serverName);

    if (index === -1) {
      throw Object.assign(
        new Error(`Server "${serverName}" not found`),
        { statusCode: 404, code: 'SERVER_NOT_FOUND' },
      );
    }

    overrides.splice(index, 1);
    await this.saveRoomOverrides(nanoid, overrides);
    return overrides;
  }

  /**
   * Toggle a server's enabled state.
   *
   * @param nanoid - Room nanoid.
   * @param serverName - Name of the server to toggle.
   * @param enabled - New enabled state.
   * @returns Updated overrides list.
   */
  async toggleServer(
    nanoid: string,
    serverName: string,
    enabled: boolean,
  ): Promise<RoomMcpOverride[]> {
    const overrides = await this.loadRoomOverrides(nanoid);
    const server = overrides.find((o) => o.name === serverName);

    if (!server) {
      throw Object.assign(
        new Error(`Server "${serverName}" not found`),
        { statusCode: 404, code: 'SERVER_NOT_FOUND' },
      );
    }

    server.enabled = enabled;
    await this.saveRoomOverrides(nanoid, overrides);
    return overrides;
  }
}

export const roomMcpRegistry = new RoomMcpRegistry();
