/**
 * Room Discovery Service — Trending & Feed
 *
 * Tracks room activity in Redis sorted sets for trending calculations.
 * Returns paginated discoverable rooms with filters.
 */
import { supabaseRead } from './supabase.js';
import { redis } from './redis.js';
import { logger } from '../lib/logger.js';

const TRENDING_KEY = 'room:trending';
const ACTIVITY_TTL = 120; // 2 min TTL for individual activity keys
const LANGUAGES_CACHE_KEY = 'cache:discover:languages';
const LANGUAGES_CACHE_TTL = 300; // 5 min TTL

const MAX_SEARCH_LENGTH = 80;

/**
 * Reduce a caller-supplied search term to something safe to interpolate into a
 * PostgREST filter string.
 *
 * `or=(a,b)` is a grammar, not a value slot: `,` separates conditions, `.`
 * separates column from operator from value, `()` groups, and `"` quotes. A term
 * dropped in raw can therefore close the filter it sits in and append its own —
 * `foo,room_type.eq.private,title.ilike.` turns one title match into a probe of
 * any column on the table. `%` and `*` are LIKE wildcards that PostgREST gives
 * no way to escape, so a bare `%` matches every row.
 *
 * Each of those characters becomes `_`, LIKE's single-character wildcard, rather
 * than being dropped: "node.js" still matches "node.js", and nothing the caller
 * sends reaches the grammar.
 */
export function sanitizeSearchTerm(raw: unknown): string | null {
  // `?q=a&q=b` arrives as an array, `?q[x]=1` as an object — neither is a term.
  if (typeof raw !== 'string') return null;

  const trimmed = raw.trim().slice(0, MAX_SEARCH_LENGTH);
  if (!trimmed) return null;

  return trimmed
    // Matching control characters is the point here, so the rule does not apply.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[,.:()"\\%*]/g, '_');
}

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
  if (roomIds.length === 0) return scores;

  try {
    // One command for the whole feed. This was a `ZSCORE` per room, awaited in
    // sequence, so a 60-room trending page paid 60 Redis round trips to score it.
    const raw = await redis.zmscore(TRENDING_KEY, ...roomIds);
    raw?.forEach((score, i) => {
      if (score !== null) scores.set(roomIds[i], parseFloat(score));
    });
  } catch {
    // Ignore
  }
  return scores;
}

/**
 * Scope a room feed to a college through the owner's membership.
 *
 * The college tab used to read every verified student's id and hand the array to
 * `.in('owner_id', userIds)`. PostgREST puts that array in the query string, so a
 * college of 2,000 students built a URL past the 8 kB limit and the tab answered
 * `414 URI Too Long` — and the fallback for a college with no members at all was
 * a `'__none__'` sentinel that a uuid column rejects outright. This join carries
 * one id no matter how large the college grows.
 */
const COLLEGE_OWNER_JOIN = 'users!inner(college_members!inner(college_id))';

/**
 * Room types a discovery feed may surface. A private room needs an invite code to
 * join, so its title and join id do not belong in a feed.
 */
const DISCOVERABLE_ROOM_TYPES = ['public', 'college'];

/** Shape a room row for the feed: flatten the member count, drop the join keys. */
function toFeedRoom(
  r: Record<string, unknown>,
  extra?: Record<string, unknown>,
): Record<string, unknown> {
  return {
    ...r,
    member_count: ((r.room_members as Array<{ count: number }>) ?? [])[0]?.count ?? 0,
    room_members: undefined,
    users: undefined,
    owner: r.owner ?? null,
    ...extra,
  };
}

const DISCOVER_CACHE_TTL = 15; // 15s cache for discovery feeds to reduce Supabase query latency

/**
 * Query the discover feed with filters.
 */
export async function discoverRooms(params: {
  tab?: string;
  language?: string;
  college_id?: string;
  // Typed loosely on purpose: this arrives from `req.query`, where Express hands
  // back an array for a repeated key and an object for a bracketed one. The
  // sanitizer rejects both rather than trusting the route's cast.
  q?: unknown;
  limit?: number;
  offset?: number;
  userId?: string | null;
}): Promise<{
  rooms: Array<Record<string, unknown>>;
  total: number;
}> {
  const limit = Math.min(params.limit ?? 20, 50);
  const offset = params.offset ?? 0;
  const search = sanitizeSearchTerm(params.q);

  // Generate cache key for high-frequency discovery queries
  const cacheKey = `cache:discover:${params.tab ?? 'live'}:${params.language ?? 'all'}:${params.college_id ?? 'all'}:${search ?? 'none'}:${limit}:${offset}`;
  try {
    const cached = await redis.get(cacheKey);
    if (cached) {
      return JSON.parse(cached);
    }
  } catch {
    // Ignore Redis errors and proceed with direct query
  }

  // Trending tab: use Redis sorted set
  if (params.tab === 'trending') {
    const trendingIds = await getTrendingRoomIds(limit * 3, 0); // fetch more to allow filtering, no offset
    const scores = await getTrendingScores(trendingIds);

    if (trendingIds.length > 0) {
      const { data: rooms } = await supabaseRead
        .from('rooms')
        .select('*, room_members(count), owner:users!owner_id(id, username, display_name, avatar_url)')
        .in('id', trendingIds)
        .in('room_type', DISCOVERABLE_ROOM_TYPES)
        .eq('is_live', true)
        .is('closed_at', null)
        .order('created_at', { ascending: false });

      if (rooms) {
        // Attach scores and sort by Redis order
        const scored = rooms.map((r: Record<string, unknown>) =>
          toFeedRoom(r, { trending_score: scores.get(r.id as string) ?? 0 }),
        );
        scored.sort((a: Record<string, unknown>, b: Record<string, unknown>) =>
          (b.trending_score as number) - (a.trending_score as number));

        const result = { rooms: scored.slice(offset, offset + limit), total: scored.length };
        try {
          await redis.setex(cacheKey, DISCOVER_CACHE_TTL, JSON.stringify(result));
        } catch {
          // Ignore cache write error
        }
        return result;
      }
    }

    // Fallback: return recent rooms if trending set is empty
  }

  // The college tab is the same feed under a different scope, not a query of its
  // own. Routed through here it keeps the language and search filters that the
  // early-returning branch ignored, reports an exact total rather than the length
  // of the page it just fetched, and surfaces a failed query instead of
  // swallowing it into an empty feed.
  //
  // Only a resolved membership scopes it. `tab=my_college` with no college_id —
  // an anonymous caller, or a user who has not verified a college — used to fall
  // through here with the room-type filter skipped, which listed every live
  // private room's title and join id.
  const collegeId = params.tab === 'my_college' ? params.college_id : undefined;

  // Live Now by default, scoped to a college when one resolved.
  //
  // Read-routed: a feed is a snapshot of what other people are doing, so a room that
  // went live a moment ago showing up on the next poll instead of this one is not a
  // defect. Nothing here gates access — a private room is excluded by the query, not
  // by a permission read that a stale replica could answer wrongly.
  let query = supabaseRead
    .from('rooms')
    .select(
      collegeId ? `*, room_members(count), owner:users!owner_id(id, username, display_name, avatar_url), ${COLLEGE_OWNER_JOIN}` : '*, room_members(count), owner:users!owner_id(id, username, display_name, avatar_url)',
      { count: 'exact' },
    )
    .eq('is_live', true)
    .is('closed_at', null);

  // Apply filters
  if (collegeId) {
    // The `!inner` embed makes it a join; this picks the college out of it.
    query = query
      .eq('users.college_members.college_id', collegeId)
      .in('room_type', DISCOVERABLE_ROOM_TYPES);
  } else {
    query = query.eq('room_type', 'public');
  }

  if (params.language) {
    query = query.eq('language', params.language);
  }

  if (params.q) {
    const search = sanitizeSearchTerm(params.q);
    if (search) {
      query = query.or(`title.ilike.%${search}%,description.ilike.%${search}%`);
    }
  }

  const { data: rooms, error, count } = await query
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) {
    logger.error('Discover query failed', { error: error.message });
    return { rooms: [], total: 0 };
  }

  // The select string is chosen at runtime, so supabase-js cannot parse a row
  // type out of it. The shape is the same either way: a room, plus the embeds
  // `toFeedRoom` flattens away.
  const rows = (rooms ?? []) as unknown as Array<Record<string, unknown>>;
  const roomList = rows.map((r) => toFeedRoom(r));
  const finalResult = { rooms: roomList, total: count ?? roomList.length };

  try {
    await redis.setex(cacheKey, DISCOVER_CACHE_TTL, JSON.stringify(finalResult));
  } catch {
    // Ignore Redis cache write error
  }

  return finalResult;
}

/**
 * Get list of available languages for filtering.
 */
export async function getLanguages(): Promise<string[]> {
  try {
    const cached = await redis.get(LANGUAGES_CACHE_KEY);
    if (cached) return JSON.parse(cached);
  } catch {
    // Cache miss fallback
  }

  const { data } = await supabaseRead
    .from('rooms')
    .select('language')
    .eq('is_live', true)
    .is('closed_at', null);

  if (!data) return [];
  const uniqueLangs = Array.from(new Set(data.map((r: { language: string }) => r.language))).sort();

  try {
    await redis.setex(LANGUAGES_CACHE_KEY, LANGUAGES_CACHE_TTL, JSON.stringify(uniqueLangs));
  } catch {
    // Ignore Redis error
  }

  return uniqueLangs;
}
