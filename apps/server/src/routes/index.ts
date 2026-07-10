import { Router } from 'express';
import authRoutes from './auth.js';
import roomRoutes from './rooms.js';
import executeRoutes from './execute.js';
import aiRoutes from './ai.js';
import webhookRoutes from './webhooks.js';

const router = Router();

// API v1 routes
router.use('/auth', authRoutes);
router.use('/rooms', roomRoutes);
router.use('/execute', executeRoutes);
router.use('/ai', aiRoutes);
router.use('/webhooks', webhookRoutes);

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
