import { Router } from 'express';
import authRoutes from './auth.js';
import roomRoutes from './rooms.js';
import executeRoutes from './execute.js';
import aiRoutes from './ai.js';
import contributionRoutes from './contributions.js';
import vfsRoutes from './vfs.js';
import collegeRoutes from './colleges.js';

const router = Router();

// API v1 routes
router.use('/auth', authRoutes);
router.use('/rooms', roomRoutes);
router.use('/rooms', contributionRoutes);
router.use('/rooms', vfsRoutes);
router.use('/colleges', collegeRoutes);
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
