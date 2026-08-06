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
// Webhooks are mounted separately in index.ts with raw body parser

// Health check
router.get('/health', (_req, res) => {
  res.json({
    success: true,
    data: {
      status: 'ok',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    },
  });
});

export default router;
