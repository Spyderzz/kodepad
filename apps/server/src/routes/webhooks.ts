import { Router } from 'express';
import { logger } from '../lib/logger.js';

const router = Router();

/**
 * POST /api/v1/webhooks/clerk
 * Handle Clerk webhook events (user.created, user.updated, user.deleted).
 * Verifies webhook signature using Svix.
 */
router.post('/clerk', (req, res) => {
  // TODO: Verify Svix signature, parse event, upsert user in Supabase
  const eventType = req.body?.type;
  logger.info('Received Clerk webhook', { type: eventType });

  res.json({ success: true });
});

export default router;
