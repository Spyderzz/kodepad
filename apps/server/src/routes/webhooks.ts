import { Router } from 'express';
import { Webhook } from 'svix';
import { config } from '../lib/config.js';
import { logger } from '../lib/logger.js';
import { supabase } from '../services/supabase.js';
import { cascadeDeleteUser } from '../services/users.js';

const router = Router();

/**
 * Raised when a webhook was understood but could not be persisted.
 *
 * Svix only retries deliveries that fail with a non-2xx status, so answering
 * 200 after a failed write strands the event forever: the Clerk user exists but
 * the `users` row never appears, and every later request for that account fails
 * to resolve. Throwing here reaches the route's catch, which answers 500 and
 * lets Svix redeliver. All three handlers are idempotent (upsert / update by
 * `clerk_id`), so a redelivery is safe.
 */
class WebhookPersistenceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WebhookPersistenceError';
  }
}

/**
 * POST /api/v1/webhooks/clerk
 * Handle Clerk webhook events.
 *
 * Uses raw body parser (express.raw) for Svix signature verification.
 *
 * Events handled:
 * - user.created → upsert into users table
 * - user.updated → update user record
 * - user.deleted → soft-delete user record
 */
router.post('/clerk', async (req, res) => {
  try {
    // req.body is a Buffer from express.raw() — convert to string
    const bodyString = req.body instanceof Buffer
      ? req.body.toString('utf-8')
      : typeof req.body === 'string'
        ? req.body
        : JSON.stringify(req.body);

    // Verify webhook signature using Svix
    const svixId = req.headers['svix-id'] as string;
    const svixTimestamp = req.headers['svix-timestamp'] as string;
    const svixSignature = req.headers['svix-signature'] as string;

    if (!svixId || !svixTimestamp || !svixSignature) {
      logger.warn('Missing Svix headers on Clerk webhook');
      res.status(400).json({
        success: false,
        error: { code: 'MISSING_SVIX_HEADERS', message: 'Missing required Svix headers' },
      });
      return;
    }

    const wh = new Webhook(config.clerk.webhook_secret);

    let payload: { type: string; data: Record<string, unknown> };
    try {
      payload = wh.verify(bodyString, {
        'svix-id': svixId,
        'svix-timestamp': svixTimestamp,
        'svix-signature': svixSignature,
      }) as { type: string; data: Record<string, unknown> };
    } catch (svixErr) {
      logger.warn('Invalid Clerk webhook signature', { error: (svixErr as Error).message });
      res.status(401).json({
        success: false,
        error: { code: 'INVALID_SIGNATURE', message: 'Webhook signature verification failed' },
      });
      return;
    }

    const { type, data } = payload;
    logger.info('Processing Clerk webhook', { type });

    switch (type) {
      case 'user.created': {
        const clerkId = data.id as string;
        const emailAddresses = data.email_addresses as Array<{ email_address: string }> | undefined;
        const email = emailAddresses?.[0]?.email_address ?? null;
        const username = (data.username as string) ?? null;
        const firstName = (data.first_name as string) ?? '';
        const lastName = (data.last_name as string) ?? '';
        const displayName = [firstName, lastName].filter(Boolean).join(' ') || null;
        const avatarUrl = (data.image_url as string) ?? null;

        const { error: upsertError } = await supabase.from('users').upsert(
          {
            clerk_id: clerkId,
            email,
            username,
            display_name: displayName,
            avatar_url: avatarUrl,
          },
          { onConflict: 'clerk_id', ignoreDuplicates: false },
        );

        if (upsertError) {
          logger.error('Failed to upsert user from webhook', {
            error: upsertError.message,
            clerkId,
          });
          throw new WebhookPersistenceError(`user.created upsert failed: ${upsertError.message}`);
        }

        logger.info('User upserted from Clerk webhook', { clerkId });
        break;
      }

      case 'user.updated': {
        const updClerkId = data.id as string;
        const updEmailAddresses = data.email_addresses as Array<{ email_address: string }> | undefined;
        const updEmail = updEmailAddresses?.[0]?.email_address ?? null;
        const updUsername = (data.username as string) ?? null;
        const updFirstName = (data.first_name as string) ?? '';
        const updLastName = (data.last_name as string) ?? '';
        const updDisplayName = [updFirstName, updLastName].filter(Boolean).join(' ') || null;
        const updAvatarUrl = (data.image_url as string) ?? null;

        const { error: updateError } = await supabase
          .from('users')
          .update({
            email: updEmail,
            username: updUsername,
            display_name: updDisplayName,
            avatar_url: updAvatarUrl,
          })
          .eq('clerk_id', updClerkId);

        if (updateError) {
          logger.error('Failed to update user from webhook', {
            error: updateError.message,
            clerkId: updClerkId,
          });
          throw new WebhookPersistenceError(`user.updated failed: ${updateError.message}`);
        }

        logger.info('User updated from Clerk webhook', { clerkId: updClerkId });
        break;
      }

      case 'user.deleted': {
        const delClerkId = data.id as string;
        try {
          // Reuse the same cascade cleanup as DELETE /auth/me so a dashboard
          // deletion closes owned rooms, revokes invites, and removes memberships
          // instead of leaving orphans.
          const deleted = await cascadeDeleteUser(delClerkId);

          if (!deleted) {
            // No local row to delete (already gone or never synced) — not an error.
            logger.info('user.deleted: no matching local user', { clerkId: delClerkId });
            break;
          }

          logger.info('User soft-deleted + cascade cleaned from Clerk webhook', { clerkId: delClerkId });
        } catch (err) {
          // A persistence failure must answer 500 so Svix redelivers.
          throw new WebhookPersistenceError(`user.deleted failed: ${(err as Error).message}`);
        }
        break;
      }

      default:
        logger.debug('Unhandled Clerk webhook type', { type });
    }

    res.json({ success: true });
  } catch (err) {
    const retryable = err instanceof WebhookPersistenceError;
    logger.error('Clerk webhook handler error', {
      error: (err as Error).message,
      retryable,
    });
    // 500 asks Svix to redeliver. Both branches use it: a transient database
    // failure and an unexpected crash are equally worth a second attempt.
    res.status(500).json({
      success: false,
      error: {
        code: retryable ? 'WEBHOOK_PERSISTENCE_FAILED' : 'WEBHOOK_ERROR',
        message: 'Internal webhook processing error',
      },
    });
  }
});

export default router;
