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
import { rateLimit } from '../middleware/rateLimit.js';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { pipeline } from 'node:stream/promises';
import { config } from '../lib/config.js';
import { logger } from '../lib/logger.js';
import { supabase } from '../services/supabase.js';

const router = Router();

// One replay fans out into many segment requests, so the budget is high — but it
// is still a budget: each request costs a Spaces GET plus egress.
const proxyLimit = rateLimit({ bucket: 'spaces', max_requests: config.rate_limit.proxy_per_min });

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
router.get('/:key(*)', optionalAuth, proxyLimit, async (req, res, next) => {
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

    // Reject relative segments outright. S3 treats keys as opaque strings so
    // these are not traversal there, but they let one object be named several
    // ways — and the room-id the access check reads is parsed from that name.
    if (key.split('/').some((seg) => seg === '..' || seg === '.')) {
      res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'Invalid recording key format' } });
      return;
    }

    // Extract room ID from key: recordings/{roomId}/segment_XXXX.yjs.gz
    const keyParts = key.split('/');
    if (keyParts.length < 3) {
      res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'Invalid recording key format' } });
      return;
    }
    const roomId = keyParts[1];

    // The room id comes from the caller-controlled URL path. Reject anything
    // that is not a UUID up front so PostgREST never sees a malformed id.
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!UUID_RE.test(roomId)) {
      res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'Invalid recording key format' } });
      return;
    }

    // Access check: room member or public room
    const reqAny = req as unknown as Record<string, unknown>;
    const clerkId = (reqAny.user as { sub?: string })?.sub ?? null;
    let hasAccess = false;
    let isPublicRoom = false;

    const { data: room } = await supabase
      .from('rooms')
      .select('id, room_type')
      .eq('id', roomId)
      .maybeSingle();

    if (room) {
      isPublicRoom = room.room_type === 'public';
      hasAccess = isPublicRoom;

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

    // Only a public room's segments may enter a shared cache. Every response
    // here passes an authorization check first, so marking a private room's
    // segment `public` lets any intermediary (nginx, CDN, corporate proxy)
    // store it and later replay it to a client that would have been refused.
    if (isPublicRoom) {
      res.setHeader('Cache-Control', 'public, max-age=86400');
    } else {
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.setHeader('Vary', 'Authorization');
    }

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
