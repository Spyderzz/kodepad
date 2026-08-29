/**
 * MCP Server Registry Routes (Phase 5.8)
 *
 * CRUD API for room-level MCP server registration.
 * - GET    /rooms/:nanoid/mcp-servers     — List servers (members)
 * - POST   /rooms/:nanoid/mcp-servers     — Register a server (owner only)
 * - DELETE /rooms/:nanoid/mcp-servers/:name — Remove a server (owner only)
 * - PATCH  /rooms/:nanoid/mcp-servers/:name — Toggle server (owner only)
 *
 * Security:
 * - All endpoints require authentication
 * - POST/DELETE/PATCH require room ownership
 * - MCP_ALLOW_USER_SERVERS must be true
 * - Only HTTP/SSE transports allowed
 * - Hostnames restricted to MCP_ALLOWED_HOSTS
 */

import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { config } from '../lib/config.js';
import { logger } from '../lib/logger.js';
import { roomMcpRegistry } from '../services/mcp/registry.js';
import { supabase } from '../services/supabase.js';
import type { RoomMcpOverride } from '@kodepad/shared';

const router = Router();

// ─── Helpers ─────────────────────────────────────────────────────────

/**
 * Check if user server feature is enabled.
 */
function isUserServersEnabled(): boolean {
  return config.mcp.allow_user_servers;
}

/**
 * Get the authenticated user's Clerk sub.
 */
function getUserId(req: Request): string | null {
  const user = (req as unknown as Record<string, unknown>).user as
    | { sub: string }
    | undefined;
  return user?.sub ?? null;
}

/**
 * Get the Supabase user ID from Clerk sub.
 */
async function resolveDbUserId(clerkId: string): Promise<string | null> {
  const { data } = await supabase
    .from('users')
    .select('id')
    .eq('clerk_id', clerkId)
    .single();
  return data?.id ?? null;
}

/**
 * Verify room membership and return room data.
 */
async function verifyRoomAccess(
  nanoid: string,
  clerkId: string,
): Promise<{ roomId: string; role: string } | null> {
  const dbUserId = await resolveDbUserId(clerkId);
  if (!dbUserId) return null;

  const { data } = await supabase
    .from('room_members')
    .select('room_id, role, rooms!inner(nanoid)')
    .eq('user_id', dbUserId)
    .eq('rooms.nanoid', nanoid)
    .single();

  if (!data) return null;

  return {
    roomId: data.room_id,
    role: data.role,
  };
}

/**
 * Verify room ownership.
 */
async function verifyRoomOwnership(
  nanoid: string,
  clerkId: string,
): Promise<{ roomId: string } | null> {
  const dbUserId = await resolveDbUserId(clerkId);
  if (!dbUserId) return null;

  // First check if user is the owner via room_members
  const { data: memberData } = await supabase
    .from('room_members')
    .select('room_id, role, rooms!inner(nanoid, owner_id)')
    .eq('user_id', dbUserId)
    .eq('rooms.nanoid', nanoid)
    .single();

  if (!memberData) return null;

  // Check if user is the owner via room_members.role or rooms.owner_id
  if (memberData.role === 'owner') {
    return { roomId: memberData.room_id };
  }

  // Also check rooms.owner_id directly
  const roomData = memberData.rooms as unknown as { owner_id: string };
  if (roomData && roomData.owner_id === dbUserId) {
    return { roomId: memberData.room_id };
  }

  return null;
}

// ─── Routes ──────────────────────────────────────────────────────────

/**
 * GET /rooms/:nanoid/mcp-servers
 * List MCP servers registered for a room.
 */
router.get(
  '/:nanoid/mcp-servers',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!isUserServersEnabled()) {
        res.status(403).json({
          success: false,
          error: {
            code: 'USER_SERVERS_DISABLED',
            message: 'User-registered MCP servers are not enabled',
          },
        });
        return;
      }

      const nanoid = String(req.params.nanoid);
      const clerkId = getUserId(req);
      if (!clerkId) {
        res.status(401).json({
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
        });
        return;
      }

      // Verify user is a member of the room
      const access = await verifyRoomAccess(nanoid, clerkId);
      if (!access) {
        res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Room not found or access denied' },
        });
        return;
      }

      // Get overrides from database
      const overrides = await roomMcpRegistry.loadRoomOverrides(nanoid);

      // Get live status
      const status = roomMcpRegistry.getRegistryStatus(nanoid);

      res.json({
        success: true,
        data: {
          servers: overrides.map((o) => ({
            ...o,
            status: status.room_servers.find((s) => s.name === o.name) ?? null,
          })),
          limits: status.limits,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * POST /rooms/:nanoid/mcp-servers
 * Register a new MCP server for a room.
 */
router.post(
  '/:nanoid/mcp-servers',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!isUserServersEnabled()) {
        res.status(403).json({
          success: false,
          error: {
            code: 'USER_SERVERS_DISABLED',
            message: 'User-registered MCP servers are not enabled',
          },
        });
        return;
      }

      const nanoid = String(req.params.nanoid);
      const clerkId = getUserId(req);
      if (!clerkId) {
        res.status(401).json({
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
        });
        return;
      }

      // Verify user is the owner
      const ownership = await verifyRoomOwnership(nanoid, clerkId);
      if (!ownership) {
        res.status(403).json({
          success: false,
          error: {
            code: 'NOT_OWNER',
            message: 'Only room owners can register MCP servers',
          },
        });
        return;
      }

      // Validate request body
      const { name, url, transport } = req.body;

      if (!name || typeof name !== 'string') {
        res.status(400).json({
          success: false,
          error: { code: 'INVALID_NAME', message: 'Server name is required' },
        });
        return;
      }

      if (!url || typeof url !== 'string') {
        res.status(400).json({
          success: false,
          error: { code: 'INVALID_URL', message: 'Server URL is required' },
        });
        return;
      }

      // Validate URL format
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(url);
      } catch {
        res.status(400).json({
          success: false,
          error: { code: 'INVALID_URL', message: 'Invalid URL format' },
        });
        return;
      }

      // Only allow HTTP/HTTPS
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        res.status(400).json({
          success: false,
          error: {
            code: 'INVALID_PROTOCOL',
            message: 'Only HTTP and HTTPS URLs are allowed',
          },
        });
        return;
      }

      // Validate transport type
      const validTransports = ['http', 'sse'];
      if (!transport || !validTransports.includes(transport)) {
        res.status(400).json({
          success: false,
          error: {
            code: 'INVALID_TRANSPORT',
            message: 'Transport must be "http" or "sse"',
          },
        });
        return;
      }

      const override: RoomMcpOverride = {
        name: name.trim(),
        url: url.trim(),
        transport: transport as 'http' | 'sse',
        enabled: true,
      };

      // Add to room
      const overrides = await roomMcpRegistry.addServerToRoom(nanoid, override);

      // Connect the server
      await roomMcpRegistry.connectRoomServers(nanoid, overrides);

      // Get status after connection
      const status = roomMcpRegistry.getRegistryStatus(nanoid);

      res.status(201).json({
        success: true,
        data: {
          server: override,
          status: status.room_servers.find((s) => s.name === override.name) ?? null,
          limits: status.limits,
        },
      });
    } catch (err) {
      // Handle known errors
      if ((err as any).statusCode) {
        const error = err as any;
        res.status(error.statusCode).json({
          success: false,
          error: {
            code: error.code || 'ERROR',
            message: error.message,
          },
        });
        return;
      }
      next(err);
    }
  },
);

/**
 * DELETE /rooms/:nanoid/mcp-servers/:name
 * Remove an MCP server from a room.
 */
router.delete(
  '/:nanoid/mcp-servers/:name',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!isUserServersEnabled()) {
        res.status(403).json({
          success: false,
          error: {
            code: 'USER_SERVERS_DISABLED',
            message: 'User-registered MCP servers are not enabled',
          },
        });
        return;
      }

      const nanoid = String(req.params.nanoid);
      const name = String(req.params.name);
      const clerkId = getUserId(req);
      if (!clerkId) {
        res.status(401).json({
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
        });
        return;
      }

      // Verify user is the owner
      const ownership = await verifyRoomOwnership(nanoid, clerkId);
      if (!ownership) {
        res.status(403).json({
          success: false,
          error: {
            code: 'NOT_OWNER',
            message: 'Only room owners can remove MCP servers',
          },
        });
        return;
      }

      // Remove from room
      const overrides = await roomMcpRegistry.removeServerFromRoom(nanoid, name);

      // Reconnect remaining servers
      await roomMcpRegistry.connectRoomServers(nanoid, overrides);

      // Get status
      const status = roomMcpRegistry.getRegistryStatus(nanoid);

      res.json({
        success: true,
        data: {
          limits: status.limits,
        },
      });
    } catch (err) {
      if ((err as any).statusCode) {
        const error = err as any;
        res.status(error.statusCode).json({
          success: false,
          error: {
            code: error.code || 'ERROR',
            message: error.message,
          },
        });
        return;
      }
      next(err);
    }
  },
);

/**
 * PATCH /rooms/:nanoid/mcp-servers/:name
 * Toggle an MCP server's enabled state.
 */
router.patch(
  '/:nanoid/mcp-servers/:name',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!isUserServersEnabled()) {
        res.status(403).json({
          success: false,
          error: {
            code: 'USER_SERVERS_DISABLED',
            message: 'User-registered MCP servers are not enabled',
          },
        });
        return;
      }

      const nanoid = String(req.params.nanoid);
      const name = String(req.params.name);
      const clerkId = getUserId(req);
      if (!clerkId) {
        res.status(401).json({
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
        });
        return;
      }

      // Verify user is the owner
      const ownership = await verifyRoomOwnership(nanoid, clerkId);
      if (!ownership) {
        res.status(403).json({
          success: false,
          error: {
            code: 'NOT_OWNER',
            message: 'Only room owners can toggle MCP servers',
          },
        });
        return;
      }

      // Validate request body
      const { enabled } = req.body;
      if (typeof enabled !== 'boolean') {
        res.status(400).json({
          success: false,
          error: {
            code: 'INVALID_ENABLED',
            message: 'enabled must be a boolean',
          },
        });
        return;
      }

      // Toggle server
      const overrides = await roomMcpRegistry.toggleServer(nanoid, name, enabled);

      // Reconnect with new state
      await roomMcpRegistry.connectRoomServers(nanoid, overrides);

      // Get status
      const status = roomMcpRegistry.getRegistryStatus(nanoid);

      res.json({
        success: true,
        data: {
          server: overrides.find((o) => o.name === name) ?? null,
          status: status.room_servers.find((s) => s.name === name) ?? null,
          limits: status.limits,
        },
      });
    } catch (err) {
      if ((err as any).statusCode) {
        const error = err as any;
        res.status(error.statusCode).json({
          success: false,
          error: {
            code: error.code || 'ERROR',
            message: error.message,
          },
        });
        return;
      }
      next(err);
    }
  },
);

export default router;
