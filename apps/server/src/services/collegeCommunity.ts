/**
 * College Community Service — Leaderboards & Events
 *
 * Leaderboard functions use Redis sorted sets for real-time scoring.
 * Event functions use Supabase for persistence.
 */
import { supabase, supabaseRead } from './supabase.js';
import { redis } from './redis.js';
import { logger } from '../lib/logger.js';
import type {
  CollegeLeaderboardEntry,
  CollegeEvent,
  CreateEventRequest,
  UpdateEventRequest,
  CollegeEventsQuery,
} from '@kodepad/shared';

// ─── Constants ──────────────────────────────────────────────────

const LEADERBOARD_TTL = 90 * 24 * 60 * 60; // 90 days in seconds
const ACTIVITY_WEIGHTS: Record<string, number> = {
  room_create: 10,
  contribution_approved: 20,
  execution_run: 1,
  room_join: 2,
};

// ─── Helpers ─────────────────────────────────────────────────────

/**
 * Get the Redis key for a college's weekly leaderboard.
 * Format: college:leaderboard:{collegeId}:{year}-{week}
 */
function leaderboardKey(collegeId: string, date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  // ISO week number
  const startOfYear = new Date(Date.UTC(year, 0, 1));
  const diff = date.getTime() - startOfYear.getTime();
  const week = Math.ceil((diff / 86400000 + startOfYear.getUTCDay() + 1) / 7);
  return `college:leaderboard:${collegeId}:${year}-${String(week).padStart(2, '0')}`;
}

/**
 * Get the current week string in YYYY-WW format.
 */
export function currentWeek(date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  const startOfYear = new Date(Date.UTC(year, 0, 1));
  const diff = date.getTime() - startOfYear.getTime();
  const week = Math.ceil((diff / 86400000 + startOfYear.getUTCDay() + 1) / 7);
  return `${year}-${String(week).padStart(2, '0')}`;
}

// ─── Leaderboard ────────────────────────────────────────────────

/**
 * Record a leaderboard activity for a college member.
 *
 * @param collegeId - The college UUID
 * @param userId - The user's Supabase UUID
 * @param activityType - One of: room_create, contribution_approved, execution_run, room_join
 * @param weight - Optional override weight (defaults to predefined weight)
 */
export async function recordActivity(
  collegeId: string,
  userId: string,
  activityType: string,
  weight?: number,
): Promise<void> {
  const score = weight ?? ACTIVITY_WEIGHTS[activityType] ?? 1;
  const key = leaderboardKey(collegeId);

  try {
    // Increment total score
    await redis.zincrby(key, score, userId);
    // Increment breakdown in a hash
    const breakdownKey = `${key}:breakdown:${userId}`;
    await redis.hincrby(breakdownKey, activityType, score);
    await redis.expire(breakdownKey, LEADERBOARD_TTL);
    // Set TTL for the leaderboard sorted set
    await redis.expire(key, LEADERBOARD_TTL);
  } catch (err) {
    logger.error('Failed to record leaderboard activity', {
      error: (err as Error).message,
      collegeId,
      userId,
      activityType,
    });
  }
}

// --- Leaderboard entry hydration ------------------------------------

interface ProfileRow {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
}

/** Read the four activity counters out of a breakdown hash. */
function readBreakdown(raw?: Record<string, string>): CollegeLeaderboardEntry['breakdown'] {
  return {
    room_create: parseInt(raw?.room_create ?? '0'),
    contribution_approved: parseInt(raw?.contribution_approved ?? '0'),
    execution_run: parseInt(raw?.execution_run ?? '0'),
    room_join: parseInt(raw?.room_join ?? '0'),
  };
}

/**
 * Fetch every entrant's breakdown hash in a single round trip.
 *
 * `HGETALL` has no multi-key form, so the reads are pipelined rather than merged
 * into one command; a missing or errored hash is simply left out of the map and
 * read back as zeroes, exactly as a hash that has expired used to be.
 */
async function fetchBreakdowns(
  key: string,
  userIds: string[],
): Promise<Map<string, Record<string, string>>> {
  const out = new Map<string, Record<string, string>>();
  if (userIds.length === 0) return out;

  const pipeline = redis.pipeline();
  for (const userId of userIds) pipeline.hgetall(`${key}:breakdown:${userId}`);
  const replies = await pipeline.exec();

  replies?.forEach(([err, value], i) => {
    if (err || !value) return;
    out.set(userIds[i], value as Record<string, string>);
  });
  return out;
}

/**
 * Fetch the display profile of every entrant in a single query.
 *
 * Read-routed: the ranking itself comes from Redis, and this only puts names and
 * avatars on it. A row the replica has not seen yet reads as a null username, which
 * is the same thing this already returns for a user whose profile row is missing.
 */
async function fetchProfiles(userIds: string[]): Promise<Map<string, ProfileRow>> {
  const out = new Map<string, ProfileRow>();
  if (userIds.length === 0) return out;

  const { data } = await supabaseRead
    .from('users')
    .select('id, username, display_name, avatar_url')
    .in('id', userIds);

  for (const row of (data ?? []) as ProfileRow[]) out.set(row.id, row);
  return out;
}

const LEADERBOARD_CACHE_TTL = 15; // 15 seconds TTL for fast cached responses

/**
 * Get the weekly leaderboard for a college.
 *
 * @param collegeId - College UUID
 * @param weekStr - Week string in YYYY-WW format (defaults to current week)
 * @param limit - Max entries (default 50)
 * @returns Leaderboard entries sorted by score descending
 */
export async function getLeaderboard(
  collegeId: string,
  weekStr?: string,
  limit: number = 50,
): Promise<CollegeLeaderboardEntry[]> {
  const key = weekStr ? `college:leaderboard:${collegeId}:${weekStr}` : leaderboardKey(collegeId);
  const cacheKey = `cache:${key}:${limit}`;

  try {
    const cached = await redis.get(cacheKey);
    if (cached) return JSON.parse(cached);
  } catch {
    // Cache miss fallback
  }

  try {
    // Get top N users with scores
    const results = await redis.zrevrange(key, 0, limit - 1, 'WITHSCORES');
    if (results.length === 0) return [];

    const ranked: Array<{ userId: string; score: number }> = [];
    for (let i = 0; i < results.length; i += 2) {
      ranked.push({ userId: results[i], score: parseFloat(results[i + 1]) });
    }
    const userIds = ranked.map((r) => r.userId);

    // One pipelined round trip for the breakdowns and one query for the profiles,
    // both at once. This loop used to await a `HGETALL` and a single-row Supabase
    // select per entrant, so rendering a full 50-place board cost 50 Redis round
    // trips and 50 HTTP requests, serially, before the first row could be sent.
    const [breakdowns, profiles] = await Promise.all([
      fetchBreakdowns(key, userIds),
      fetchProfiles(userIds),
    ]);

    const leaderboard = ranked.map((entry, rank) => {
      const profile = profiles.get(entry.userId);
      return {
        rank: rank + 1,
        user_id: entry.userId,
        username: profile?.username ?? null,
        display_name: profile?.display_name ?? null,
        avatar_url: profile?.avatar_url ?? null,
        score: entry.score,
        breakdown: readBreakdown(breakdowns.get(entry.userId)),
      };
    });

    try {
      await redis.setex(cacheKey, LEADERBOARD_CACHE_TTL, JSON.stringify(leaderboard));
    } catch {
      // Ignore cache write error
    }

    return leaderboard;
  } catch (err) {
    logger.error('Failed to get leaderboard', {
      error: (err as Error).message,
      collegeId,
      weekStr,
    });
    return [];
  }
}

/**
 * Get a specific user's rank and score on the leaderboard.
 */
export async function getUserRank(
  collegeId: string,
  userId: string,
  weekStr?: string,
): Promise<CollegeLeaderboardEntry | null> {
  const key = weekStr ? `college:leaderboard:${collegeId}:${weekStr}` : leaderboardKey(collegeId);

  try {
    const score = await redis.zscore(key, userId);
    if (score === null) return null;

    const rank = await redis.zrevrank(key, userId);
    const breakdownKey = `${key}:breakdown:${userId}`;
    const breakdownRaw = await redis.hgetall(breakdownKey);

    // Same display-only hydration as `fetchProfiles`, for a single entrant.
    const { data: user } = await supabaseRead
      .from('users')
      .select('username, display_name, avatar_url')
      .eq('id', userId)
      .single();

    return {
      rank: rank !== null ? rank + 1 : 0,
      user_id: userId,
      username: user?.username ?? null,
      display_name: user?.display_name ?? null,
      avatar_url: user?.avatar_url ?? null,
      score: parseFloat(score),
      breakdown: readBreakdown(breakdownRaw),
    };
  } catch (err) {
    logger.error('Failed to get user rank', {
      error: (err as Error).message,
      collegeId,
      userId,
    });
    return null;
  }
}

// ─── Events ──────────────────────────────────────────────────────

/**
 * Create a new college event.
 */
export async function createEvent(
  collegeId: string,
  data: CreateEventRequest,
  createdBy: string,
): Promise<{ success: boolean; message: string; event?: CollegeEvent }> {
  const { title, description, event_type, starts_at, ends_at, capacity, room_nanoid } = data;

  if (!title || typeof title !== 'string' || title.trim().length === 0) {
    return { success: false, message: 'Title is required' };
  }

  const validTypes = ['workshop', 'challenge', 'hackathon'];
  if (!validTypes.includes(event_type)) {
    return { success: false, message: `Event type must be one of: ${validTypes.join(', ')}` };
  }

  const startDate = new Date(starts_at);
  const endDate = new Date(ends_at);

  if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
    return { success: false, message: 'Invalid start or end date' };
  }

  if (endDate <= startDate) {
    return { success: false, message: 'End date must be after start date' };
  }

  try {
    const { data: event, error } = await supabase
      .from('college_events')
      .insert({
        college_id: collegeId,
        title: title.trim(),
        description: description?.trim() ?? '',
        event_type,
        starts_at: startDate.toISOString(),
        ends_at: endDate.toISOString(),
        capacity: capacity ?? null,
        room_nanoid: room_nanoid?.trim() ?? null,
        created_by: createdBy,
      })
      .select()
      .single();

    if (error || !event) {
      logger.error('Failed to create event', { error: error?.message, collegeId });
      return { success: false, message: 'Failed to create event' };
    }

    return { success: true, message: 'Event created', event };
  } catch (err) {
    logger.error('Failed to create event', { error: (err as Error).message, collegeId });
    return { success: false, message: 'Failed to create event' };
  }
}

/**
 * Update an existing college event. Only college admins can update.
 */
export async function updateEvent(
  eventId: string,
  data: UpdateEventRequest,
): Promise<{ success: boolean; message: string; event?: CollegeEvent }> {
  const updates: Record<string, unknown> = {};

  if (data.title !== undefined) updates.title = data.title.trim();
  if (data.description !== undefined) updates.description = data.description.trim();
  if (data.event_type !== undefined) updates.event_type = data.event_type;
  if (data.starts_at !== undefined) updates.starts_at = new Date(data.starts_at).toISOString();
  if (data.ends_at !== undefined) updates.ends_at = new Date(data.ends_at).toISOString();
  if (data.capacity !== undefined) updates.capacity = data.capacity;
  if (data.room_nanoid !== undefined) updates.room_nanoid = data.room_nanoid?.trim() ?? null;

  if (Object.keys(updates).length === 0) {
    return { success: false, message: 'No fields to update' };
  }

  try {
    const { data: event, error } = await supabase
      .from('college_events')
      .update(updates)
      .eq('id', eventId)
      .select()
      .single();

    if (error || !event) {
      logger.error('Failed to update event', { error: error?.message, eventId });
      return { success: false, message: 'Failed to update event' };
    }

    return { success: true, message: 'Event updated', event };
  } catch (err) {
    logger.error('Failed to update event', { error: (err as Error).message, eventId });
    return { success: false, message: 'Failed to update event' };
  }
}

/**
 * Delete / cancel an event (soft-delete by marking with a past end date, or hard-delete).
 */
export async function deleteEvent(
  eventId: string,
): Promise<{ success: boolean; message: string }> {
  try {
    const { error } = await supabase
      .from('college_events')
      .delete()
      .eq('id', eventId);

    if (error) {
      logger.error('Failed to delete event', { error: error.message, eventId });
      return { success: false, message: 'Failed to delete event' };
    }

    return { success: true, message: 'Event deleted' };
  } catch (err) {
    logger.error('Failed to delete event', { error: (err as Error).message, eventId });
    return { success: false, message: 'Failed to delete event' };
  }
}

/**
 * Get events for a college with optional filters.
 */
export async function getEvents(
  collegeId: string,
  query: CollegeEventsQuery = {},
): Promise<CollegeEvent[]> {
  const limit = Math.min(query.limit ?? 20, 50);
  const offset = query.offset ?? 0;
  const now = new Date().toISOString();

  let dbQuery = supabase
    .from('college_events')
    .select('*')
    .eq('college_id', collegeId);

  // Upcoming vs past filter
  if (query.upcoming) {
    dbQuery = dbQuery.gte('ends_at', now);
  } else if (query.past) {
    dbQuery = dbQuery.lt('ends_at', now);
  }

  // Event type filter
  if (query.event_type) {
    dbQuery = dbQuery.eq('event_type', query.event_type);
  }

  const { data, error } = await dbQuery
    .order('starts_at', { ascending: query.upcoming ?? true })
    .range(offset, offset + limit - 1);

  if (error) {
    logger.error('Failed to get events', { error: error.message, collegeId });
    return [];
  }

  return data ?? [];
}

/**
 * Register a user for an event. Enforces capacity limit.
 */
export async function registerForEvent(
  eventId: string,
  userId: string,
): Promise<{ success: boolean; message: string }> {
  try {
    // Fetch the event to check capacity
    const { data: event, error: fetchError } = await supabase
      .from('college_events')
      .select('capacity, ends_at')
      .eq('id', eventId)
      .single();

    if (fetchError || !event) {
      return { success: false, message: 'Event not found' };
    }

    // Check if event has ended
    if (new Date(event.ends_at) < new Date()) {
      return { success: false, message: 'This event has already ended' };
    }

    // Check capacity
    if (event.capacity) {
      const { count } = await supabase
        .from('event_registrations')
        .select('id', { count: 'exact', head: true })
        .eq('event_id', eventId);

      if (count !== null && count >= event.capacity) {
        return { success: false, message: 'Event is at full capacity' };
      }
    }

    // Register
    const { error } = await supabase
      .from('event_registrations')
      .insert({ event_id: eventId, user_id: userId });

    if (error) {
      if (error.code === '23505') {
        return { success: false, message: 'Already registered for this event' };
      }
      logger.error('Failed to register for event', { error: error.message, eventId });
      return { success: false, message: 'Failed to register' };
    }

    return { success: true, message: 'Registered successfully' };
  } catch (err) {
    logger.error('Failed to register for event', { error: (err as Error).message, eventId });
    return { success: false, message: 'Failed to register' };
  }
}

/**
 * Cancel a user's registration for an event.
 */
export async function cancelRegistration(
  eventId: string,
  userId: string,
): Promise<{ success: boolean; message: string }> {
  try {
    const { error } = await supabase
      .from('event_registrations')
      .delete()
      .eq('event_id', eventId)
      .eq('user_id', userId);

    if (error) {
      logger.error('Failed to cancel registration', { error: error.message, eventId });
      return { success: false, message: 'Failed to cancel registration' };
    }

    return { success: true, message: 'Registration cancelled' };
  } catch (err) {
    logger.error('Failed to cancel registration', { error: (err as Error).message, eventId });
    return { success: false, message: 'Failed to cancel registration' };
  }
}

/**
 * Get registrations for an event (with user info).
 */
export async function getEventRegistrations(
  eventId: string,
): Promise<Array<{ id: string; user_id: string; username: string | null; display_name: string | null; avatar_url: string | null; registered_at: string }>> {
  try {
    const { data, error } = await supabase
      .from('event_registrations')
      .select(`
        id, user_id, registered_at,
        users!inner(username, display_name, avatar_url)
      `)
      .eq('event_id', eventId)
      .order('registered_at', { ascending: true });

    if (error) {
      logger.error('Failed to get registrations', { error: error.message, eventId });
      return [];
    }

    return (data ?? []).map((r: Record<string, unknown>) => {
      const user = r.users as { username: string | null; display_name: string | null; avatar_url: string | null };
      return {
        id: r.id as string,
        user_id: r.user_id as string,
        username: user?.username ?? null,
        display_name: user?.display_name ?? null,
        avatar_url: user?.avatar_url ?? null,
        registered_at: r.registered_at as string,
      };
    });
  } catch (err) {
    logger.error('Failed to get registrations', { error: (err as Error).message, eventId });
    return [];
  }
}

/**
 * Check if a user is registered for an event.
 */
export async function isRegistered(
  eventId: string,
  userId: string,
): Promise<boolean> {
  try {
    const { data } = await supabase
      .from('event_registrations')
      .select('id')
      .eq('event_id', eventId)
      .eq('user_id', userId)
      .maybeSingle();

    return data !== null;
  } catch {
    return false;
  }
}

/**
 * Archive a weekly leaderboard from Redis to Supabase for permanent storage.
 * Called by the archival cron job (or manually for backfill).
 *
 * @param collegeId - College UUID
 * @param weekStr - Week string in 'YYYY-WW' format
 * @returns Number of entries archived
 */
export async function archiveLeaderboardWeek(
  collegeId: string,
  weekStr: string
): Promise<{ archived: number; errors: string[] }> {
  const key = `college:leaderboard:${collegeId}:${weekStr}`;

  // Fetch full leaderboard from Redis (top N with scores)
  const results = await redis.zrevrange(key, 0, -1, 'WITHSCORES');
  if (results.length === 0) {
    return { archived: 0, errors: ['Leaderboard key not found or empty'] };
  }

  const entries: Array<{
    userId: string;
    score: number;
    breakdown: { room_create: number; contribution_approved: number; execution_run: number; room_join: number };
  }> = [];

  for (let i = 0; i < results.length; i += 2) {
    const userId = results[i];
    const score = parseFloat(results[i + 1]);

    // Get breakdown
    const breakdownKey = `${key}:breakdown:${userId}`;
    const breakdownRaw = await redis.hgetall(breakdownKey);

    entries.push({
      userId,
      score,
      breakdown: {
        room_create: parseInt(breakdownRaw?.room_create ?? '0'),
        contribution_approved: parseInt(breakdownRaw?.contribution_approved ?? '0'),
        execution_run: parseInt(breakdownRaw?.execution_run ?? '0'),
        room_join: parseInt(breakdownRaw?.room_join ?? '0'),
      },
    });
  }

  // Insert into Supabase
  const errors: string[] = [];
  let archived = 0;

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const { error } = await supabase
      .from('college_leaderboard_archive')
      .upsert({
        college_id: collegeId,
        week: weekStr,
        user_id: e.userId,
        rank: i + 1,
        score: e.score,
        room_create: e.breakdown.room_create,
        contribution_approved: e.breakdown.contribution_approved,
        execution_run: e.breakdown.execution_run,
        room_join: e.breakdown.room_join,
      }, { onConflict: 'college_id,week,user_id' });

    if (error) {
      errors.push(`user ${e.userId}: ${error.message}`);
    } else {
      archived++;
    }
  }

  // Record job completion
  await supabase
    .from('leaderboard_archive_job')
    .upsert({
      college_id: collegeId,
      week: weekStr,
      status: errors.length > 0 ? 'failed' : 'completed',
      archived_count: archived,
      error_message: errors.length > 0 ? errors.join('; ') : null,
      completed_at: new Date().toISOString(),
    }, { onConflict: 'college_id,week' });

  return { archived, errors };
}

/**
 * Run archival for all active colleges for the previous week.
 * This is meant to be called by a cron job (e.g., weekly on Monday).
 */
export async function runWeeklyLeaderboardArchival(): Promise<void> {
  const lastWeek = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const weekStr = currentWeek(lastWeek);

  // Find all active colleges
  const { data: colleges, error } = await supabase
    .from('colleges')
    .select('id')
    .eq('status', 'active');

  if (error || !colleges || colleges.length === 0) {
    logger.warn('No active colleges found for leaderboard archival');
    return;
  }

  // Create pending jobs
  for (const c of colleges) {
    await supabase
      .from('leaderboard_archive_job')
      .upsert({
        college_id: c.id,
        week: weekStr,
        status: 'pending',
        source: 'redis',
      }, { onConflict: 'college_id,week' });
  }

  // Process each college
  for (const c of colleges) {
    try {
      const { archived, errors } = await archiveLeaderboardWeek(c.id, weekStr);
      if (errors.length > 0) {
        logger.error('Leaderboard archival partial failure', {
          collegeId: c.id,
          week: weekStr,
          archived,
          errors,
        });
      } else {
        logger.info('Leaderboard archived successfully', {
          collegeId: c.id,
          week: weekStr,
          archived,
        });
      }
    } catch (err) {
      logger.error('Leaderboard archival failed', {
        collegeId: c.id,
        week: weekStr,
        error: (err as Error).message,
      });
    }
  }
}
