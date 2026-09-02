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
import mcpServersRoutes from './mcpServers.js';
import { checkDbConnection, hasReadReplica } from '../services/supabase.js';
import { checkRedisConnection } from '../services/redis.js';
import { checkPooledDbConnection } from '../services/pgPool.js';

const router = Router();

// API v1 routes
router.use('/auth', authRoutes);
router.use('/rooms/discover', discoveryRoutes);
router.use('/rooms', roomRoutes);
router.use('/rooms', contributionRoutes);
router.use('/rooms', vfsRoutes);
router.use('/rooms', recordingRoutes);
router.use('/rooms', mcpServersRoutes);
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
  const [dbOk, redisOk, poolOk] = await Promise.all([
    checkDbConnection(),
    checkRedisConnection(),
    // `null` when no direct-SQL endpoint is configured, which is not a fault.
    checkPooledDbConnection(),
  ]);

  // A configured pooler that cannot be reached is a real degradation — the surfaces
  // that need SQL are down — but an absent one must never report as such, or turning
  // the feature off would pin every deployment at 'degraded'.
  const healthy = dbOk && redisOk && poolOk !== false;

  // Probes and load balancers key off the HTTP status, so a degraded dependency
  // must surface as a non-2xx. The body still carries the structured breakdown.
  res.status(healthy ? 200 : 503).json({
    success: true,
    data: {
      status: healthy ? 'ok' : 'degraded',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
      latency_ms: Date.now() - start,
      dependencies: {
        supabase: dbOk ? 'ok' : 'unhealthy',
        redis: redisOk ? 'ok' : 'unhealthy',
        // Reported by name so a probe can tell a healthy pooler apart from no pooler,
        // and so a misconfigured read endpoint is visible without reading the env.
        postgres_pool: poolOk === null ? 'not_configured' : poolOk ? 'ok' : 'unhealthy',
        supabase_read: hasReadReplica ? 'replica' : 'primary',
      },
    },
  });
});

export default router;
