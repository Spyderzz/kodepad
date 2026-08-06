/**
 * Spaces Proxy Routes
 *
 * Proxies download requests for recording segments stored in DigitalOcean Spaces.
 * Browsers cannot directly access Spaces objects, so we proxy through the API.
 *
 * GET /api/v1/spaces/* — Download a stored object by key
 */
import { Router } from 'express';
import { optionalAuth } from '../middleware/auth.js';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { pipeline } from 'node:stream/promises';
import { config } from '../lib/config.js';
import { logger } from '../lib/logger.js';
import { supabase } from '../services/supabase.js';

const router = Router();

const s3 = new S3Client({
  region: config.spaces.region,
  endpoint: `https://${config.spaces.region}.digitaloceanspaces.com`,
  credentials: {
    accessKeyId: config.spaces.access_key,
    secretAccessKey: config.spaces.secret_key,
  },
});

/**
 * GET /api/v1/spaces/:key(*)
 *
 * Proxy a download from DigitalOcean Spaces.
 * Key can contain slashes (e.g., recordings/room123/segment_0001.yjs.gz)
 * so we use a wildcard route.
 */
router.get('/:key(*)', optionalAuth, async (req, res, next) => {
  try {
    const params = req.params as Record<string, string>;
    const key = params['key(*)'] ?? params.key;

    if (!key) {
      res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'Object key is required' } });
      return;
    }

    // Sanity check: only allow recording segments
    if (!key.startsWith('recordings/')) {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Access denied' } });
      return;
    }

    // Extract room ID from key: recordings/{roomId}/segment_XXXX.yjs.gz
    const keyParts = key.split('/');
    if (keyParts.length < 3) {
      res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'Invalid recording key format' } });
      return;
    }
    const roomId = keyParts[1];

    // Access check: room member or public room
    const reqAny = req as unknown as Record<string, unknown>;
    const clerkId = (reqAny.user as { sub?: string })?.sub ?? null;
    let hasAccess = false;

    const { data: room } = await supabase
      .from('rooms')
      .select('id, room_type')
      .eq('id', roomId)
      .maybeSingle();

    if (room) {
      hasAccess = room.room_type === 'public';

      if (!hasAccess && clerkId) {
        const { data: user } = await supabase
          .from('users')
          .select('id')
          .eq('clerk_id', clerkId)
          .single();

        if (user) {
          const { data: member } = await supabase
            .from('room_members')
            .select('role')
            .eq('room_id', roomId)
            .eq('user_id', user.id)
            .maybeSingle();

          hasAccess = member !== null && member.role !== 'banned';
        }
      }
    }

    if (!hasAccess) {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'No access to recording' } });
      return;
    }

    const command = new GetObjectCommand({
      Bucket: config.spaces.bucket,
      Key: key,
    });

    const response = await s3.send(command);

    // Set response headers
    res.setHeader('Content-Type', response.ContentType ?? 'application/gzip');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    if (response.ContentLength) {
      res.setHeader('Content-Length', response.ContentLength);
    }

    // AWS SDK v3 returns Body as a Node.js Readable stream
    const body = response.Body as NodeJS.ReadableStream | undefined;
    if (!body) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Object body not found' } });
      return;
    }

    // Pipe the S3 stream to the Express response
    // If client disconnects mid-stream, the pipeline aborts silently
    try {
      await pipeline(body, res);
    } catch {
      // Client likely disconnected — that's expected, no action needed
    }
  } catch (err) {
    logger.error('Spaces proxy error', { error: (err as Error).message });
    if ((err as Error & { name: string }).name === 'NoSuchKey') {
      if (!res.headersSent) {
        res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Recording segment not found' } });
      }
      return;
    }
    next(err);
  }
});

export default router;
