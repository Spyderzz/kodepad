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

/**
 * Sync all CP accounts (nightly cron).
 * Iterates all user_cp_accounts, fetches latest stats, updates rows.
 */
export async function syncAllCpStats(): Promise<{
  total: number;
  updated: number;
  failed: number;
}> {
  const { supabase } = await import('./supabase.js');
  const { fetchCodeforcesStats, fetchLeetCodeStats, fetchCodeChefStats } = await import('./cpClients.js');

  const { data: accounts, error } = await supabase
    .from('user_cp_accounts')
    .select('id, user_id, platform, handle');

  if (error || !accounts) {
    logger.error('Failed to fetch CP accounts for sync', { error: error?.message });
    return { total: 0, updated: 0, failed: 0 };
  }

  let updated = 0;
  let failed = 0;

  for (const acc of accounts) {
    let stats: { rating?: number; max_rating?: number; solved_count?: number } | null = null;

    try {
      switch (acc.platform) {
        case 'codeforces':
          stats = await fetchCodeforcesStats(acc.handle);
          break;
        case 'leetcode':
          stats = await fetchLeetCodeStats(acc.handle);
          break;
        case 'codechef':
          stats = await fetchCodeChefStats(acc.handle);
          break;
      }
    } catch (err) {
      logger.error('CP sync fetch failed', { error: (err as Error).message, platform: acc.platform, handle: acc.handle });
      failed++;
      continue;
    }

    if (!stats) {
      failed++;
      continue;
    }

    const { error: updErr } = await supabase
      .from('user_cp_accounts')
      .update({
        rating: stats.rating ?? null,
        max_rating: stats.max_rating ?? null,
        solved_count: stats.solved_count ?? null,
        last_synced_at: new Date().toISOString(),
        verified: true,
      })
      .eq('id', acc.id);

    if (updErr) {
      logger.error('CP sync update failed', { error: updErr.message, id: acc.id });
      failed++;
    } else {
      updated++;
    }

    // Small delay to be polite to APIs
    await new Promise((r) => setTimeout(r, 200));
  }

  logger.info('Nightly CP stats sync complete', { total: accounts.length, updated, failed });
  return { total: accounts.length, updated, failed };
}