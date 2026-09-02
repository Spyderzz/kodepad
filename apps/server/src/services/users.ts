/**
 * User lifecycle services shared by the auth routes and the Clerk webhook
 * handler. Keeping the account-deletion cascade in one place ensures a user
 * deleted via DELETE /auth/me and a user deleted in the Clerk dashboard
 * (`user.deleted` webhook) clean up identically.
 */
import { supabase } from './supabase.js';
import { logger } from '../lib/logger.js';

/** The subset of the user row callers need after a cascade delete. */
export interface DeletedUserRow {
  id: string;
  email: string | null;
  username: string | null;
  display_name: string | null;
  created_at: string;
}

/**
 * Thrown when a persistence step of the cascade fails. The Clerk webhook maps
 * this to HTTP 500 so Svix redelivers — a transient DB failure must not strand
 * the `user.deleted` event with orphaned rooms left behind.
 */
export class UserCascadeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserCascadeError';
  }
}

/**
 * Soft-delete a user row and cascade-clean up their owned rooms, invites and
 * memberships.
 *
 * Persistence failures throw `UserCascadeError` so webhook delivery can retry;
 * the *cascade cleanup* after a successful soft-delete stays best-effort
 * (logged, never thrown) because the user row is already deleted by then —
 * failing the whole request would only cause a duplicate deletion attempt.
 *
 * @returns the deleted user's row, or null when no user matches the clerk id
 *          (already deleted, or never synced).
 */
export async function cascadeDeleteUser(clerkId: string): Promise<DeletedUserRow | null> {
  if (!clerkId) return null;

  const { data: user, error: fetchError } = await supabase
    .from('users')
    .select('id, email, username, display_name, created_at')
    .eq('clerk_id', clerkId)
    .maybeSingle();

  if (fetchError) {
    throw new UserCascadeError(`user fetch failed: ${fetchError.message}`);
  }
  if (!user) return null;

  // Fetch owned rooms before closing them so the export can include them.
  const { data: rooms, error: roomsError } = await supabase
    .from('rooms')
    .select('id, nanoid, title, created_at')
    .eq('owner_id', user.id);

  if (roomsError) {
    throw new UserCascadeError(`owned-rooms fetch failed: ${roomsError.message}`);
  }

  // Soft-delete the user — the authoritative step.
  const { error: deleteError } = await supabase
    .from('users')
    .update({ deleted_at: new Date().toISOString() })
    .eq('clerk_id', clerkId);

  if (deleteError) {
    throw new UserCascadeError(`user soft-delete failed: ${deleteError.message}`);
  }

  // Cascade cleanup: close owned rooms, revoke invites, remove memberships.
  try {
    if (rooms && rooms.length > 0) {
      const roomIds = rooms.map((r: { id: string }) => r.id);
      await supabase.from('rooms').update({ is_live: false, closed_at: new Date().toISOString() }).in('id', roomIds);
      await supabase.from('room_invites').update({ revoked: true }).in('room_id', roomIds);
    }
    await supabase.from('room_members').delete().eq('user_id', user.id);
  } catch (cleanupErr) {
    logger.error('Soft-delete cascade cleanup failed (non-fatal)', { error: (cleanupErr as Error).message, user_id: user.id });
  }

  return { id: user.id, email: user.email, username: user.username, display_name: user.display_name, created_at: user.created_at };
}
