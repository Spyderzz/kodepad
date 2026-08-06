/**
 * Room Discovery Service — Trending & Feed
 *
 * Tracks room activity in Redis sorted sets for trending calculations.
 * Returns paginated discoverable rooms with filters.
 */
import { supabase } from './supabase.js';
import { redis } from './redis.js';
import { logger } from '../lib/logger.js';

const TRENDING_KEY = 'room:trending';
const ACTIVITY_TTL = 120; // 2 min TTL for individual activity keys

/**
 * Record an activity event in a room (joins, messages, reactions).
 * Increments the room's trending score in a Redis sorted set.
 * Called by WS handlers and route handlers.
 */
export async function recordActivity(roomId: string, weight: number = 1): Promise<void> {
  try {
    await redis.zincrby(TRENDING_KEY, weight, roomId);
    // Set TTL so stale entries decay
    await redis.expire(TRENDING_KEY, ACTIVITY_TTL * 3);
  } catch (err) {
    logger.error('Failed to record activity', { error: (err as Error).message });
  }
}

/**
 * Record a college leaderboard activity.
 * Increments the user's score in the college's weekly leaderboard sorted set.
 * Called when a user performs an activity in a college room.
 */
export async function recordCollegeActivity(
  collegeId: string,
  userId: string,
  activityType: 'room_create' | 'contribution_approved' | 'execution_run' | 'room_join',
  weight?: number
): Promise<void> {
  try {
    const { recordActivity } = await import('./collegeCommunity.js');
    await recordActivity(collegeId, userId, activityType, weight);
  } catch (err) {
    logger.error('Failed to record college activity', { error: (err as Error).message });
  }
}

/**
 * Get trending room IDs sorted by activity score.
 */
async function getTrendingRoomIds(limit: number = 20, offset: number = 0): Promise<string[]> {
  try {
    const ids = await redis.zrevrange(TRENDING_KEY, offset, offset + limit - 1);
    return ids;
  } catch {
    return [];
  }
}

/**
 * Get trending scores for a set of room IDs.
 */
async function getTrendingScores(roomIds: string[]): Promise<Map<string, number>> {
  const scores = new Map<string, number>();
  try {
    for (const id of roomIds) {
      const score = await redis.zscore(TRENDING_KEY, id);
      if (score !== null) {
        scores.set(id, parseFloat(score));
      }
    }
  } catch {
    // Ignore
  }
  return scores;
}

/**
 * Query the discover feed with filters.
 */
export async function discoverRooms(params: {
  tab?: string;
  language?: string;
  college_id?: string;
  q?: string;
  limit?: number;
  offset?: number;
  userId?: string | null;
}): Promise<{
  rooms: Array<Record<string, unknown>>;
  total: number;
}> {
  const limit = Math.min(params.limit ?? 20, 50);
  const offset = params.offset ?? 0;

  // Trending tab: use Redis sorted set
  if (params.tab === 'trending') {
    const trendingIds = await getTrendingRoomIds(limit * 3, 0); // fetch more to allow filtering, no offset
    const scores = await getTrendingScores(trendingIds);

    if (trendingIds.length > 0) {
      const { data: rooms } = await supabase
        .from('rooms')
        .select('*, room_members(count)')
        .in('id', trendingIds)
        .eq('is_live', true)
        .is('closed_at', null)
        .order('created_at', { ascending: false });

      if (rooms) {
        // Attach scores and sort by Redis order
        const scored = rooms.map((r: Record<string, unknown>) => ({
          ...r,
          member_count: ((r.room_members as Array<{ count: number }>) ?? [])[0]?.count ?? 0,
          trending_score: scores.get(r.id as string) ?? 0,
          room_members: undefined,
        }));
        scored.sort((a: Record<string, unknown>, b: Record<string, unknown>) =>
          (b.trending_score as number) - (a.trending_score as number));

        return { rooms: scored.slice(offset, offset + limit), total: scored.length };
      }
    }

    // Fallback: return recent rooms if trending set is empty
  }

  // My College tab: filter by user's college
  if (params.tab === 'my_college' && params.college_id) {
    // Find users in this college
    const { data: members } = await supabase
      .from('college_members')
      .select('user_id')
      .eq('college_id', params.college_id);

    // Find rooms where owner or members are from this college
    const userIds = (members ?? []).map((m: { user_id: string }) => m.user_id);
    const { data: collegeRooms } = await supabase
      .from('rooms')
      .select('*, room_members(count)')
      .eq('is_live', true)
      .is('closed_at', null)
      .in('owner_id', userIds.length > 0 ? userIds : ['__none__'])
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    const roomList = (collegeRooms ?? []).map((r: Record<string, unknown>) => ({
      ...r,
      member_count: ((r.room_members as Array<{ count: number }>) ?? [])[0]?.count ?? 0,
      room_members: undefined,
    }));

    return { rooms: roomList, total: roomList.length };
  }

  // Default / Live Now tab: most recent public rooms
  let query = supabase
    .from('rooms')
    .select('*, room_members(count)', { count: 'exact' })
    .eq('is_live', true)
    .is('closed_at', null);

  // Apply filters
  if (params.tab !== 'my_college') {
    query = query.eq('room_type', 'public');
  }

  if (params.language) {
    query = query.eq('language', params.language);
  }

  if (params.q) {
    query = query.or(`title.ilike.%${params.q}%,description.ilike.%${params.q}%`);
  }

  const { data: rooms, error, count } = await query
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) {
    logger.error('Discover query failed', { error: error.message });
    return { rooms: [], total: 0 };
  }

  const roomList = (rooms ?? []).map((r: Record<string, unknown>) => ({
    ...r,
    member_count: ((r.room_members as Array<{ count: number }>) ?? [])[0]?.count ?? 0,
    room_members: undefined,
  }));

  return { rooms: roomList, total: count ?? roomList.length };
}

/**
 * Get list of available languages for filtering.
 */
export async function getLanguages(): Promise<string[]> {
  const { data } = await supabase
    .from('rooms')
    .select('language')
    .eq('is_live', true)
    .is('closed_at', null);

  if (!data) return [];
  return [...new Set(data.map((r: { language: string }) => r.language))].sort();
}
