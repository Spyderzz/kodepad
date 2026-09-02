/**
 * User lifecycle services shared by the auth routes and the Clerk webhook
 * handler. Keeping the account-deletion cascade in one place ensures a user
 * deleted via DELETE /auth/me and a user deleted in the Clerk dashboard
 * (`user.deleted` webhook) clean up identically.
 */
import { supabase } from './supabase.js';
import { logger } from '../lib/logger.js';

/**
 * Soft-delete a user row and cascade-clean up their owned rooms, invites and
 * memberships. Best-effort by design: the user row soft-delete is the
 * authoritative step; the cleanup runs afterward and failures are logged but
 * never allowed to fail the caller (account deletion must still succeed).
 *
 * @returns the resolved user row (with id), or null if the clerk id is missing.
 */
export async function cascadeDeleteUser(clerkId: string): Promise<{ id: string; email: string | null; username: string | null; display_name: string | null; created_at: string } | null> {
  if (!clerkId) return null;

  const { data: user, error: fetchError } = await supabase
    .from('users')
    .select('id, email, username, display_name, created_at')
    .eq('clerk_id', clerkId)
    .maybeSingle();

  if (fetchError) {
    logger.error('Failed to fetch user for cascade delete', { error: fetchError.message, clerkId });
    return null;
  }
  if (!user) return null;

  // Fetch owned rooms before closing them so the export can include them.
  const { data: rooms } = await supabase
    .from('rooms')
    .select('id, nanoid, title, created_at')
    .eq('owner_id', user.id);

  // Soft-delete the user
  const { error: deleteError } = await supabase
    .from('users')
    .update({ deleted_at: new Date().toISOString() })
    .eq('clerk_id', clerkId);

  if (deleteError) {
    logger.error('Failed to soft-delete user', { error: deleteError.message, clerkId });
    return null;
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
