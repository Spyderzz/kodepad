/**
 * VFS Routes — Virtual File System for multi-file editing
 *
 * GET    /:nanoid/vfs/tree        — List files in a room
 * POST   /:nanoid/vfs/files       — Create a new file
 * DELETE /:nanoid/vfs/files/:path — Delete a file
 *
 * File renames are a client-side CRDT operation on the shared Yjs `vfs` Map
 * (see useMultiFile.ts) — there is deliberately no server PATCH route, since a
 * REST rename would race the collaborative state.
 */
import { Router } from 'express';
import { requireAuth, optionalAuth } from '../middleware/auth.js';
import { supabase } from '../services/supabase.js';
import { logger } from '../lib/logger.js';
import type { RoomRow } from '../db/schema.js';

const router = Router();

// ─── Helpers ───────────────────────────────────────────────────

async function findRoomByNanoid(nanoid: string): Promise<RoomRow | null> {
  const { data } = await supabase
    .from('rooms')
    .select('*')
    .eq('nanoid', nanoid)
    .maybeSingle();
  return data;
}

async function resolveDbUserId(clerkId: string): Promise<string | null> {
  const { data } = await supabase
    .from('users')
    .select('id')
    .eq('clerk_id', clerkId)
    .single();
  return data?.id ?? null;
}

async function getMemberRole(roomId: string, dbUserId: string): Promise<string | null> {
  const { data } = await supabase
    .from('room_members')
    .select('role')
    .eq('room_id', roomId)
    .eq('user_id', dbUserId)
    .maybeSingle();
  return data?.role ?? null;
}

/**
 * GET /api/v1/rooms/:nanoid/vfs/tree
 * Returns the list of files in the room's VFS.
 */
router.get('/:nanoid/vfs/tree', optionalAuth, async (req, res, next) => {
  try {
    const nanoid = req.params.nanoid as string;
    const room = await findRoomByNanoid(nanoid);
    if (!room) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Room not found' } });
      return;
    }

    // Fetch file metadata from Supabase
    const { data: files, error } = await supabase
      .from('file_metadata')
      .select('*')
      .eq('room_id', room.id)
      .order('path', { ascending: true });

    if (error) {
      logger.error('Failed to fetch file tree', { error: error.message, room_id: room.id });
      res.status(500).json({
        success: false,
        error: { code: 'QUERY_FAILED', message: 'Failed to fetch file tree' },
      });
      return;
    }

    res.json({ success: true, data: files ?? [] });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/rooms/:nanoid/vfs/files
 * Create a new file in the room (owner/collaborator).
 */
router.post('/:nanoid/vfs/files', requireAuth, async (req, res, next) => {
  try {
    const nanoid = req.params.nanoid as string;
    const room = await findRoomByNanoid(nanoid);
    if (!room) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Room not found' } });
      return;
    }

    const reqAny = req as unknown as Record<string, unknown>;
    const clerkId = (reqAny.user as { sub: string })?.sub;
    if (!clerkId) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Auth required' } });
      return;
    }

    const dbUserId = await resolveDbUserId(clerkId);
    if (!dbUserId) {
      res.status(400).json({ success: false, error: { code: 'USER_NOT_SYNCED', message: 'User not synced' } });
      return;
    }

    // Check permission: owner or collaborator can create files
    const role = await getMemberRole(room.id, dbUserId);
    if (!role || role === 'spectator' || role === 'banned') {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Only owner/collaborators can create files' } });
      return;
    }

    const { path, language } = req.body ?? {};
    if (!path || typeof path !== 'string') {
      res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'path is required' } });
      return;
    }

    // Validate path: must be a relative path without traversal attacks
    // - No leading slash (absolute paths)
    // - No leading dot (hidden files / current-dir)
    // - No '..' segments (path traversal)
    // - No consecutive slashes
    // - Only alphanumeric, hyphens, underscores, dots, and slashes
    // - Max 255 chars
    const validPath = /^[a-zA-Z0-9_][a-zA-Z0-9_\-./]*$/.test(path)
      && !path.includes('..')
      && !path.includes('//')
      && !path.startsWith('/')
      && !path.startsWith('.')
      && path.length <= 255;
    if (!validPath) {
      res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'Invalid file path. Must be a relative path without special characters.' } });
      return;
    }

    // Check for duplicate
    const { data: existing } = await supabase
      .from('file_metadata')
      .select('id')
      .eq('room_id', room.id)
      .eq('path', path)
      .maybeSingle();

    if (existing) {
      res.status(409).json({ success: false, error: { code: 'FILE_EXISTS', message: 'File already exists' } });
      return;
    }

    // Insert file metadata
    const { data, error } = await supabase
      .from('file_metadata')
      .insert({
        room_id: room.id,
        path,
        language: language ?? detectLanguage(path),
        created_by: dbUserId,
      })
      .select()
      .single();

    if (error) {
      logger.error('Failed to create file', { error: error.message, room_id: room.id, path });
      res.status(500).json({ success: false, error: { code: 'CREATE_FAILED', message: 'Failed to create file' } });
      return;
    }

    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

/**
 * DELETE /api/v1/rooms/:nanoid/vfs/files/:path
 * Delete a file from the room (owner/collaborator).
 */
router.delete('/:nanoid/vfs/files/*', requireAuth, async (req, res, next) => {
  try {
    const nanoid = req.params.nanoid as string;
    const room = await findRoomByNanoid(nanoid);
    if (!room) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Room not found' } });
      return;
    }

    const reqAny = req as unknown as Record<string, unknown>;
    const clerkId = (reqAny.user as { sub: string })?.sub;
    if (!clerkId) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Auth required' } });
      return;
    }

    const dbUserId = await resolveDbUserId(clerkId);
    if (!dbUserId) {
      res.status(400).json({ success: false, error: { code: 'USER_NOT_SYNCED', message: 'User not synced' } });
      return;
    }

    const role = await getMemberRole(room.id, dbUserId);
    if (!role || role === 'spectator' || role === 'banned') {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Only owner/collaborators can delete files' } });
      return;
    }

    const filePath = req.params[0];
    if (!filePath) {
      res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'File path is required' } });
      return;
    }

    const { error } = await supabase
      .from('file_metadata')
      .delete()
      .eq('room_id', room.id)
      .eq('path', filePath);

    if (error) {
      logger.error('Failed to delete file', { error: error.message, room_id: room.id, path: filePath });
      res.status(500).json({ success: false, error: { code: 'DELETE_FAILED', message: 'Failed to delete file' } });
      return;
    }

    res.json({ success: true, data: { message: 'File deleted' } });
  } catch (err) {
    next(err);
  }
});

/**
 * Simple language detection from file extension.
 */
function detectLanguage(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  const langMap: Record<string, string> = {
    ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript',
    py: 'python', rs: 'rust', go: 'go', java: 'java',
    rb: 'ruby', php: 'php', cs: 'csharp', cpp: 'cpp', c: 'c',
    json: 'json', md: 'markdown', html: 'html', css: 'css',
  };
  return langMap[ext] ?? 'plaintext';
}

export default router;
