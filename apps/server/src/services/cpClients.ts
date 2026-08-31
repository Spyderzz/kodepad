/**
 * CP Stats Sync Clients — Fetches public stats from Codeforces, LeetCode, CodeChef.
 *
 * Used by profiles.ts syncCpAccount and the nightly sync script.
 */
import { logger } from '../lib/logger.js';

// ─── Codeforces ─────────────────────────────────────────────────────

/**
 * Fetch Codeforces user stats.
 * API: https://codeforces.com/api/user.info?handles={handle}
 * Returns: { rating, maxRating, solvedCount }
 */
export async function fetchCodeforcesStats(handle: string): Promise<{
  rating?: number;
  max_rating?: number;
  solved_count?: number;
}> {
  const url = `https://codeforces.com/api/user.info?handles=${encodeURIComponent(handle)}`;
  try {
    const response = await fetch(url);
    if (!response.ok) return {};
    const data = await response.json();
    if (data.status !== 'OK' || !data.result?.[0]) return {};

    const user = data.result[0];
    return {
      rating: user.rating ?? undefined,
      max_rating: user.maxRating ?? undefined,
      solved_count: user.solvedCount ?? undefined,
    };
  } catch (err) {
    logger.error('Codeforces API error', { error: (err as Error).message, handle });
    return {};
  }
}

// ─── LeetCode ───────────────────────────────────────────────────────

/**
 * Fetch LeetCode user stats via public GraphQL API.
 * No auth required for public profiles.
 * Returns: { rating (if available), solvedCount }
 */
export async function fetchLeetCodeStats(handle: string): Promise<{
  rating?: number;
  solved_count?: number;
}> {
  const query = `
    query getUserProfile($username: String!) {
      matchedUser(username: $username) {
        username
        profile {
          ranking
        }
        submitStats {
          acSubmissionNum {
            difficulty
            count
          }
        }
      }
    }
  `;

  try {
    const response = await fetch('https://leetcode.com/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables: { username: handle } }),
    });

    if (!response.ok) return {};
    const data = await response.json();

    const user = data.data?.matchedUser;
    if (!user) return {};

    let solved = 0;
    for (const s of user.submitStats?.acSubmissionNum ?? []) {
      if (s.difficulty === 'All') solved = s.count;
    }

    return {
      rating: user.profile?.ranking ?? undefined, // ranking, not rating
      solved_count: solved,
    };
  } catch (err) {
    logger.error('LeetCode API error', { error: (err as Error).message, handle });
    return {};
  }
}

// ─── CodeChef ───────────────────────────────────────────────────────

/**
 * Fetch CodeChef user stats.
 * No official public API — scrape profile page.
 * Returns: { rating, max_rating, solved_count }
 */
export async function fetchCodeChefStats(handle: string): Promise<{
  rating?: number;
  max_rating?: number;
  solved_count?: number;
}> {
  // Try the unofficial API first
  const apiUrl = `https://codechef-api.vercel.app/${handle}`;
  try {
    const response = await fetch(apiUrl);
    if (response.ok) {
      const data = await response.json();
      if (data.success && data.data) {
        return {
          rating: data.data.currentRating ?? undefined,
          max_rating: data.data.highestRating ?? undefined,
          solved_count: data.data.totalSolved ?? undefined,
        };
      }
    }
  } catch {
    // Fall through to scraping
  }

  // Fallback: scrape the profile page (fragile, but works for MVP)
  try {
    const response = await fetch(`https://www.codechef.com/users/${handle}`);
    if (!response.ok) return {};
    const html = await response.text();

    // Extract rating
    const ratingMatch = html.match(/rating["\s:=]+(\d+)/i);
    const maxRatingMatch = html.match(/highest["\s:=]+(\d+)/i);

    // Extract solved count — look for typical patterns
    let solved = 0;
    const solvedMatch = html.match(/solved["\s:=]+(\d+)/i) || html.match(/problems?["\s:=]+(\d+)/i);
    if (solvedMatch) solved = parseInt(solvedMatch[1], 10);

    return {
      rating: ratingMatch ? parseInt(ratingMatch[1], 10) : undefined,
      max_rating: maxRatingMatch ? parseInt(maxRatingMatch[1], 10) : undefined,
      solved_count: solved || undefined,
    };
  } catch (err) {
    logger.error('CodeChef scrape error', { error: (err as Error).message, handle });
    return {};
  }
}

// ─── Nightly sync ───────────────────────────────────────────────────

/** A row of `user_cp_accounts`, as the nightly sync reads it. */
interface CpAccountRow {
  id: string;
  user_id: string;
  platform: string;
  handle: string;
  rating: number | null;
  max_rating: number | null;
  solved_count: number | null;
}

/** What a platform fetcher reports. Any field may be absent. */
type CpStats = { rating?: number; max_rating?: number; solved_count?: number };

/**
 * How many accounts are fetched at once.
 *
 * The loop this replaced handled one account at a time and slept 200 ms between
 * each, so 2,000 linked accounts held the nightly job — and a database connection
 * — for over fifteen minutes. Ten at a time is still a modest request rate per
 * platform, and it turns those fifteen minutes into roughly ninety seconds.
 */
const SYNC_CONCURRENCY = 10;

/** Pause between bursts, so ten at a time is still followed by a breath. */
const SYNC_CHUNK_DELAY_MS = 200;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Split a list into fixed-size chunks, in order. */
function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

/** Fetch one account's stats, or `null` when there is nothing to write back. */
async function fetchCpStats(acc: CpAccountRow): Promise<CpStats | null> {
  const { fetchCodeforcesStats, fetchLeetCodeStats, fetchCodeChefStats } = await import('./cpClients.js');

  try {
    switch (acc.platform) {
      case 'codeforces':
        return await fetchCodeforcesStats(acc.handle);
      case 'leetcode':
        return await fetchLeetCodeStats(acc.handle);
      case 'codechef':
        return await fetchCodeChefStats(acc.handle);
      default:
        // The column is a CHECK-constrained TEXT, so this should be unreachable —
        // but the old switch fell through it silently and counted the account as
        // failed with no record of why.
        logger.warn('CP sync skipped an unknown platform', { platform: acc.platform, id: acc.id });
        return null;
    }
  } catch (err) {
    logger.error('CP sync fetch failed', {
      error: (err as Error).message,
      platform: acc.platform,
      handle: acc.handle,
    });
    return null;
  }
}

/**
 * Build the row to write back.
 *
 * Every row carries the same keys deliberately: PostgREST compiles one `INSERT`
 * per batch and rejects a payload whose objects disagree about their columns. A
 * stat the platform did not report therefore falls back to the value already
 * stored rather than to `null` — the fetchers answer `{}` for an API outage
 * exactly as they do for an unrated user, and writing that blank over a good
 * rating lost data the sync had no way to recover.
 */
function syncedRow(acc: CpAccountRow, stats: CpStats): Record<string, unknown> {
  return {
    id: acc.id,
    user_id: acc.user_id,
    platform: acc.platform,
    handle: acc.handle,
    rating: stats.rating ?? acc.rating ?? null,
    max_rating: stats.max_rating ?? acc.max_rating ?? null,
    solved_count: stats.solved_count ?? acc.solved_count ?? null,
    last_synced_at: new Date().toISOString(),
    verified: true,
  };
}

/**
 * Sync all CP accounts (nightly cron).
 *
 * Fetches each linked account's latest public stats and writes them back one
 * batch at a time: `SYNC_CONCURRENCY` fetches in flight, then a single upsert for
 * whatever they returned.
 */
export async function syncAllCpStats(): Promise<{
  total: number;
  updated: number;
  failed: number;
}> {
  const { supabase } = await import('./supabase.js');

  const { data: accounts, error } = await supabase
    .from('user_cp_accounts')
    .select('id, user_id, platform, handle, rating, max_rating, solved_count');

  if (error || !accounts) {
    logger.error('Failed to fetch CP accounts for sync', { error: error?.message });
    return { total: 0, updated: 0, failed: 0 };
  }

  const rows = accounts as CpAccountRow[];
  const batches = chunk(rows, SYNC_CONCURRENCY);

  let updated = 0;
  let failed = 0;

  for (let i = 0; i < batches.length; i += 1) {
    const fetched = await Promise.all(
      batches[i].map(async (acc) => ({ acc, stats: await fetchCpStats(acc) })),
    );

    const writable = fetched
      .filter((r): r is { acc: CpAccountRow; stats: CpStats } => r.stats !== null)
      .map(({ acc, stats }) => syncedRow(acc, stats));
    failed += fetched.length - writable.length;

    if (writable.length > 0) {
      // One write per batch rather than one per account: 2,000 accounts cost 200
      // Supabase round trips instead of 2,000.
      const { error: writeErr } = await supabase
        .from('user_cp_accounts')
        .upsert(writable, { onConflict: 'id' });

      if (writeErr) {
        logger.error('CP sync batch write failed', {
          error: writeErr.message,
          count: writable.length,
        });
        failed += writable.length;
      } else {
        updated += writable.length;
      }
    }

    // Nothing is waiting behind the last batch, so do not pay for a pause after it.
    if (i < batches.length - 1) await sleep(SYNC_CHUNK_DELAY_MS);
  }

  logger.info('Nightly CP stats sync complete', { total: rows.length, updated, failed });
  return { total: rows.length, updated, failed };
}
