import { Router } from 'express';
import authRoutes from './auth.js';
import roomRoutes from './rooms.js';
import executeRoutes from './execute.js';
import aiRoutes from './ai.js';
import contributionRoutes from './contributions.js';
import vfsRoutes from './vfs.js';
import collegeRoutes from './colleges.js';
import collegeCommunityRoutes from './collegeCommunity.js';
import githubRoutes from './github.js';
import discoveryRoutes from './discovery.js';
import recordingRoutes from './recordings.js';
import spacesRoutes from './spaces.js';
import profilesRoutes from './profiles.js';
import reportsRoutes from './reports.js';
import showcasesRoutes from './showcases.js';
import challengeRoutes from './challenge.js';
import { checkDbConnection } from '../services/supabase.js';
import { checkRedisConnection } from '../services/redis.js';

const router = Router();

// API v1 routes
router.use('/auth', authRoutes);
router.use('/rooms/discover', discoveryRoutes);
router.use('/rooms', roomRoutes);
router.use('/rooms', contributionRoutes);
router.use('/rooms', vfsRoutes);
router.use('/rooms', recordingRoutes);
router.use('/spaces', spacesRoutes);
router.use('/colleges', collegeRoutes);
router.use('/colleges', collegeCommunityRoutes);
router.use('/github', githubRoutes);
router.use('/execute', executeRoutes);
router.use('/ai', aiRoutes);
// profiles.ts and challenge.ts declare their own full paths
// (`/users/@:slug`, `/profile/...`, `/rooms/:nanoid/challenge/...`),
// so they mount at the root to avoid a doubled prefix.
router.use('/', profilesRoutes);
router.use('/', challengeRoutes);
router.use('/rooms', reportsRoutes);
router.use('/', showcasesRoutes);
// Webhooks are mounted separately in index.ts with raw body parser

// Health check with dependency status
router.get('/health', async (_req, res) => {
  const start = Date.now();
  const [dbOk, redisOk] = await Promise.all([
    checkDbConnection(),
    checkRedisConnection(),
  ]);

  res.json({
    success: true,
    data: {
      status: dbOk && redisOk ? 'ok' : 'degraded',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
      latency_ms: Date.now() - start,
      dependencies: {
        supabase: dbOk ? 'ok' : 'unhealthy',
        redis: redisOk ? 'ok' : 'unhealthy',
      },
    },
  });
});

export default router;
