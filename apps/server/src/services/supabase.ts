import { createClient } from '@supabase/supabase-js';
import { config } from '../lib/config.js';
import { logger } from '../lib/logger.js';

export const supabase = createClient(config.supabase.url, config.supabase.service_role_key, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
});

/**
 * Read-only surfaces that tolerate replication lag.
 *
 * Every query in this codebase goes through PostgREST, so "add a read replica" is a
 * matter of pointing some of them at a second endpoint. Which ones is the whole
 * decision: a replica answers with data that is correct but slightly old, so it may
 * only carry queries whose answer being a second stale is invisible — a discovery
 * feed, a leaderboard's display names. Authorization checks, anything read back
 * immediately after writing it, and webhook sync stay on the primary, where a missing
 * row means the row does not exist rather than that it has not arrived yet.
 *
 * With `SUPABASE_READ_URL` unset this is the primary client itself, not a second
 * client against the same host: one connection pool, one set of keepalives, and
 * behaviour identical to every deployment before read routing existed.
 */
export const supabaseRead =
  config.supabase.read_url === config.supabase.url
    ? supabase
    : createClient(config.supabase.read_url, config.supabase.service_role_key, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      });

/** True when reads are actually going somewhere else. */
export const hasReadReplica = supabaseRead !== supabase;

// Anon client for public operations
export const supabaseAnon = createClient(config.supabase.url, config.supabase.anon_key);

/**
 * Look up the Supabase `users.id` (UUID) for a given Clerk sub.
 * Returns null if the user hasn't synced or does not exist.
 */
export async function resolveDbUserId(clerkId: string): Promise<string | null> {
  if (!clerkId) return null;
  try {
    const { data, error } = await supabase
      .from('users')
      .select('id')
      .eq('clerk_id', clerkId)
      .maybeSingle();

    if (error || !data) return null;
    return data.id;
  } catch {
    return null;
  }
}

let lastDbCheckTime = 0;
let lastDbCheckResult = true;
const DB_CHECK_CACHE_MS = 30_000;

export async function checkDbConnection(force = false): Promise<boolean> {
  const now = Date.now();
  if (!force && now - lastDbCheckTime < DB_CHECK_CACHE_MS) {
    return lastDbCheckResult;
  }

  try {
    const { error } = await supabase.from('users').select('id').limit(1);
    if (error) {
      logger.error('Database connection check failed', { error: error.message });
      lastDbCheckResult = false;
      lastDbCheckTime = now;
      return false;
    }
    lastDbCheckResult = true;
    lastDbCheckTime = now;
    return true;
  } catch (err) {
    logger.error('Database connection check threw', { error: (err as Error).message });
    lastDbCheckResult = false;
    lastDbCheckTime = now;
    return false;
  }
}
