/**
 * GitHub Import Routes
 *
 * POST   /api/v1/github/rooms/:nanoid/import  — Import a repo into a room
 * GET    /api/v1/github/repos/:owner/:repo/tree  — Get file tree (metadata)
 * GET    /api/v1/github/repos/:owner/:repo/file   — Get file content (lazy)
 */
import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { supabase } from '../services/supabase.js';
import { logger } from '../lib/logger.js';
import * as githubService from '../services/github.js';

const router = Router();

// Every route here spends the server's own GitHub API quota, so each is both
// authenticated and throttled per user. The proxy reads are cheap but chatty;
// imports walk an entire tree, so they get a much tighter budget.
const readLimit = rateLimit({ bucket: 'github:read', max_requests: 30 });
const importLimit = rateLimit({ bucket: 'github:import', max_requests: 5 });

// ─── Helpers ───────────────────────────────────────────────────

async function findRoomByNanoid(nanoid: string) {
  const { data } = await supabase
    .from('rooms')
    .select('id, owner_id')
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

// ─── POST /api/v1/github/rooms/:nanoid/import ───────────────
// Import a public repo into a room (owner/collaborator).

router.post('/rooms/:nanoid/import', requireAuth, importLimit, async (req, res, next) => {
  try {
    const reqAny = req as unknown as Record<string, unknown>;
    const clerkId = (reqAny.user as { sub?: string })?.sub;
    if (!clerkId) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Auth required' } });
      return;
    }

    const dbUserId = await resolveDbUserId(clerkId);
    if (!dbUserId) {
      res.status(400).json({ success: false, error: { code: 'USER_NOT_SYNCED', message: 'Account not synced' } });
      return;
    }

    const nanoid = req.params.nanoid as string;
    const room = await findRoomByNanoid(nanoid);
    if (!room) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Room not found' } });
      return;
    }

    // Check permission: owner or collaborator
    const role = await getMemberRole(room.id, dbUserId);
    if (!role || role === 'spectator' || role === 'banned') {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Only owner/collaborators can import repos' } });
      return;
    }

    const { repo_url, branch } = req.body ?? {};
    if (!repo_url || typeof repo_url !== 'string') {
      res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'repo_url is required' } });
      return;
    }

    const result = await githubService.importRepo(room.id, repo_url, branch);
    if ('error' in result) {
      res.status(400).json({ success: false, error: { code: 'IMPORT_FAILED', message: result.error } });
      return;
    }

    res.json({ success: true, data: { file_count: result.files.length } });
  } catch (err) {
    logger.error('GitHub import error', { error: (err as Error).message });
    next(err);
  }
});

// ─── GET /api/v1/github/repos/:owner/:repo/tree ─────────────
// Get file tree for a repo (lazy — metadata only).

router.get('/repos/:owner/:repo/tree', requireAuth, readLimit, async (req, res, next) => {
  try {
    const { owner, repo } = req.params;
    const repoUrl = `${owner}/${repo}`;
    const branch = req.query.branch as string | undefined;

    const result = await githubService.getRepoTree(repoUrl, branch);
    if ('error' in result) {
      res.status(400).json({ success: false, error: { code: 'TREE_FETCH_FAILED', message: result.error } });
      return;
    }

    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/v1/github/repos/:owner/:repo/file ─────────────
// Get file content (lazy — only when file tab opens).

router.get('/repos/:owner/:repo/file', requireAuth, readLimit, async (req, res, next) => {
  try {
    const { owner, repo } = req.params;
    const path = req.query.path as string;
    const branch = req.query.branch as string | undefined;

    if (!path) {
      res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'path query param is required' } });
      return;
    }

    const repoUrl = `${owner}/${repo}`;
    const result = await githubService.getFileContent(repoUrl, path, branch);

    if (typeof result === 'object' && 'error' in result) {
      res.status(400).json({ success: false, error: { code: 'FILE_FETCH_FAILED', message: result.error } });
      return;
    }

    res.json({ success: true, data: { content: result, path } });
  } catch (err) {
    next(err);
  }
});

export default router;
