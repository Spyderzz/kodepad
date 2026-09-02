/**
 * Profile Service — Public profiles, CP accounts, portfolio management.
 *
 * Handles all profile-related data access and business logic.
 */
import { supabase } from './supabase.js';
import { redis } from './redis.js';
import { logger } from '../lib/logger.js';
import type {
  PublicProfile,
  ProfileUpdateRequest,
  LinkCpAccountRequest,
  PortfolioItemCreateRequest,
  PortfolioItemUpdateRequest,
  ReorderPortfolioRequest,
  CpPlatform,
  PortfolioItemType,
  CpAccount,
} from '@kodepad/shared';

const MAX_PORTFOLIO_ITEMS = 5;
const PUBLIC_PROFILE_CACHE_TTL = 300; // 5 minutes
const cacheKey = (slug: string) => `profile:public:${slug.toLowerCase()}`;

// ─── Helpers ────────────────────────────────────────────────────────

async function resolveDbUserId(clerkId: string): Promise<string | null> {
  const { data } = await supabase
    .from('users')
    .select('id')
    .eq('clerk_id', clerkId)
    .single();
  return data?.id ?? null;
}

async function getCollegeForUser(userId: string): Promise<{ id: string; name: string } | null> {
  const { data } = await supabase
    .from('college_members')
    .select('college_id, colleges!inner(id, name)')
    .eq('user_id', userId)
    .maybeSingle();

  if (!data) return null;
  const college = (data as unknown as { colleges: { id: string; name: string } }).colleges;
  return college;
}

// ─── Public Profile ─────────────────────────────────────────────────

/**
 * Get a user's public profile by slug.
 * Includes computed stats.
 */
export async function getPublicProfile(slug: string): Promise<PublicProfile | null> {
  const cleanSlug = slug.trim().toLowerCase();

  // Try Redis cache first
  try {
    const cached = await redis.get(cacheKey(cleanSlug));
    if (cached) {
      return JSON.parse(cached) as PublicProfile;
    }
  } catch (cacheErr) {
    logger.debug('Redis cache miss or error reading profile cache', { slug: cleanSlug, error: (cacheErr as Error).message });
  }

  const { data: user, error } = await supabase
    .from('users')
    .select('id, username, display_name, avatar_url, created_at, bio, skills, github_url, twitter_url, website_url')
    .eq('profile_slug', cleanSlug)
    .maybeSingle();

  if (error || !user) return null;

  // Fetch CP accounts with specific columns only
  const { data: cpAccounts } = await supabase
    .from('user_cp_accounts')
    .select('id, user_id, platform, handle, rating, max_rating, solved_count, verified, last_synced_at')
    .eq('user_id', user.id)
    .order('platform', { ascending: true });

  // Fetch portfolio items with specific columns only
  const { data: portfolio } = await supabase
    .from('portfolio_items')
    .select('id, user_id, type, title, description, url, thumbnail_url, position, created_at')
    .eq('user_id', user.id)
    .order('position', { ascending: true });

  // Compute stats (bounded room language retrieval)
  const [roomsCreated, contribStats, execCount, languages, college] = await Promise.all([
    supabase.from('rooms').select('id', { count: 'exact', head: true }).eq('owner_id', user.id),
    supabase.from('contributor_stats').select('approved_count').eq('user_id', user.id),
    supabase.from('execution_logs').select('id', { count: 'exact', head: true }).eq('user_id', user.id),
    supabase.from('rooms').select('language').eq('owner_id', user.id).limit(100),
    getCollegeForUser(user.id),
  ]);

  const languagesUsed = Array.from(new Set((languages.data ?? []).map((r: { language: string }) => r.language)));

  const profile: PublicProfile = {
    user: {
      id: user.id,
      username: user.username,
      display_name: user.display_name,
      avatar_url: user.avatar_url,
      created_at: user.created_at,
    },
    bio: user.bio ?? '',
    skills: user.skills ?? [],
    github_url: user.github_url ?? '',
    twitter_url: user.twitter_url ?? '',
    website_url: user.website_url ?? '',
    cp_accounts: (cpAccounts ?? []) as PublicProfile['cp_accounts'],
    portfolio: (portfolio ?? []) as PublicProfile['portfolio'],
    stats: {
      rooms_created: roomsCreated.count ?? 0,
      contributions_approved: (contribStats.data ?? []).reduce((sum, c) => sum + (c.approved_count ?? 0), 0),
      executions_run: execCount.count ?? 0,
      languages_used: languagesUsed,
      college: college ? { id: college.id, name: college.name } : null,
      member_since: user.created_at,
    },
  };

  try {
    await redis.setex(cacheKey(cleanSlug), PUBLIC_PROFILE_CACHE_TTL, JSON.stringify(profile));
  } catch (cacheErr) {
    logger.debug('Failed to cache public profile', { slug: cleanSlug, error: (cacheErr as Error).message });
  }

  return profile;
}

/**
 * Update the current user's profile fields.
 */
export async function updateProfile(
  clerkId: string,
  data: ProfileUpdateRequest,
): Promise<{ success: boolean; message: string }> {
  const userId = await resolveDbUserId(clerkId);
  if (!userId) {
    return { success: false, message: 'User not found' };
  }

  // Validate slug uniqueness if changing
  if (data.profile_slug !== undefined && data.profile_slug.trim().length > 0) {
    const slug = data.profile_slug.trim().toLowerCase();
    const { data: existing } = await supabase
      .from('users')
      .select('id')
      .eq('profile_slug', slug)
      .neq('id', userId)
      .maybeSingle();

    if (existing) {
      return { success: false, message: 'This username is already taken' };
    }
  }

  const updates: Record<string, unknown> = {};
  if (data.bio !== undefined) updates.bio = data.bio.trim();
  if (data.skills !== undefined) updates.skills = data.skills;
  if (data.github_url !== undefined) updates.github_url = data.github_url.trim();
  if (data.twitter_url !== undefined) updates.twitter_url = data.twitter_url.trim();
  if (data.website_url !== undefined) updates.website_url = data.website_url.trim();
  if (data.profile_slug !== undefined) updates.profile_slug = data.profile_slug?.trim().toLowerCase() ?? null;

  if (Object.keys(updates).length === 0) {
    return { success: false, message: 'No fields to update' };
  }

  const { error } = await supabase
    .from('users')
    .update(updates)
    .eq('id', userId);

  if (error) {
    logger.error('Failed to update profile', { error: error.message, userId });
    return { success: false, message: 'Failed to update profile' };
  }

  // Invalidate profile cache if slug is known
  if (data.profile_slug) {
    try {
      await redis.del(cacheKey(data.profile_slug));
    } catch {
      // Ignore cache invalidation error
    }
  }

  return { success: true, message: 'Profile updated' };
}

/**
 * Set or change the user's public profile slug (@username).
 */
export async function setProfileSlug(
  clerkId: string,
  slug: string,
): Promise<{ success: boolean; message: string }> {
  const userId = await resolveDbUserId(clerkId);
  if (!userId) {
    return { success: false, message: 'User not found' };
  }

  const cleanSlug = slug.trim().toLowerCase();
  if (!/^[a-z0-9_-]{3,30}$/.test(cleanSlug)) {
    return { success: false, message: 'Slug must be 3–30 chars: lowercase letters, numbers, hyphens, underscores' };
  }

  const { data: existing } = await supabase
    .from('users')
    .select('id')
    .eq('profile_slug', cleanSlug)
    .neq('id', userId)
    .maybeSingle();

  if (existing) {
    return { success: false, message: 'This username is already taken' };
  }

  const { error } = await supabase
    .from('users')
    .update({ profile_slug: cleanSlug })
    .eq('id', userId);

  if (error) {
    logger.error('Failed to set profile slug', { error: error.message, userId });
    return { success: false, message: 'Failed to set username' };
  }

  return { success: true, message: 'Username set' };
}

// ─── CP Accounts ────────────────────────────────────────────────────

/**
 * Link a competitive programming account.
 */
export async function linkCpAccount(
  clerkId: string,
  data: LinkCpAccountRequest,
): Promise<{ success: boolean; message: string }> {
  const userId = await resolveDbUserId(clerkId);
  if (!userId) {
    return { success: false, message: 'User not found' };
  }

  const validPlatforms: CpPlatform[] = ['codeforces', 'leetcode', 'codechef'];
  if (!validPlatforms.includes(data.platform)) {
    return { success: false, message: 'Invalid platform' };
  }

  const handle = data.handle.trim();
  if (!handle) {
    return { success: false, message: 'Handle is required' };
  }

  // Upsert (platform unique per user)
  const { error } = await supabase
    .from('user_cp_accounts')
    .upsert({
      user_id: userId,
      platform: data.platform,
      handle,
      verified: false,
      last_synced_at: null,
    }, { onConflict: 'user_id,platform' });

  if (error) {
    logger.error('Failed to link CP account', { error: error.message, userId, platform: data.platform });
    return { success: false, message: 'Failed to link account' };
  }

  return { success: true, message: 'Account linked. Click "Verify" to fetch stats.' };
}

/**
 * Unlink a CP account.
 */
export async function unlinkCpAccount(
  clerkId: string,
  platform: CpPlatform,
): Promise<{ success: boolean; message: string }> {
  const userId = await resolveDbUserId(clerkId);
  if (!userId) {
    return { success: false, message: 'User not found' };
  }

  const { error } = await supabase
    .from('user_cp_accounts')
    .delete()
    .eq('user_id', userId)
    .eq('platform', platform);

  if (error) {
    logger.error('Failed to unlink CP account', { error: error.message, userId });
    return { success: false, message: 'Failed to unlink account' };
  }

  return { success: true, message: 'Account unlinked' };
}

/**
 * Trigger a manual stats sync for a CP account.
 */
export async function syncCpAccount(
  clerkId: string,
  platform: CpPlatform,
): Promise<{ success: boolean; message: string }> {
  const userId = await resolveDbUserId(clerkId);
  if (!userId) {
    return { success: false, message: 'User not found' };
  }

  const { fetchCodeforcesStats, fetchLeetCodeStats, fetchCodeChefStats } = await import('./cpClients.js');

  let stats: { rating?: number; max_rating?: number; solved_count?: number } | null = null;

  try {
    switch (platform) {
      case 'codeforces':
        stats = await fetchCodeforcesStats(platform);
        break;
      case 'leetcode':
        stats = await fetchLeetCodeStats(platform);
        break;
      case 'codechef':
        stats = await fetchCodeChefStats(platform);
        break;
    }
  } catch (err) {
    logger.error('CP stats fetch failed', { error: (err as Error).message, platform, userId });
    return { success: false, message: `Failed to fetch ${platform} stats` };
  }

  if (!stats) {
    return { success: false, message: 'No stats returned from platform API' };
  }

  const { error } = await supabase
    .from('user_cp_accounts')
    .update({
      rating: stats.rating ?? null,
      max_rating: stats.max_rating ?? null,
      solved_count: stats.solved_count ?? null,
      last_synced_at: new Date().toISOString(),
      verified: true,
    })
    .eq('user_id', userId)
    .eq('platform', platform);

  if (error) {
    logger.error('Failed to update CP account stats', { error: error.message, userId });
    return { success: false, message: 'Failed to save stats' };
  }

  return { success: true, message: 'Stats synced and verified' };
}

/**
 * Get the current user's linked CP accounts (with private fields).
 */
export async function getMyCpAccounts(
  clerkId: string,
): Promise<{ success: boolean; data: CpAccount[] }> {
  const userId = await resolveDbUserId(clerkId);
  if (!userId) {
    return { success: false, data: [] };
  }

  const { data, error } = await supabase
    .from('user_cp_accounts')
    .select('*')
    .eq('user_id', userId)
    .order('platform', { ascending: true });

  if (error) {
    logger.error('Failed to get CP accounts', { error: error.message, userId });
    return { success: false, data: [] };
  }

  return { success: true, data: (data ?? []) as CpAccount[] };
}

// ─── Portfolio ──────────────────────────────────────────────────────

/**
 * Add a portfolio item (enforces max 5).
 */
export async function addPortfolioItem(
  clerkId: string,
  data: PortfolioItemCreateRequest,
): Promise<{ success: boolean; message: string }> {
  const userId = await resolveDbUserId(clerkId);
  if (!userId) {
    return { success: false, message: 'User not found' };
  }

  // Count existing
  const { count } = await supabase
    .from('portfolio_items')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId);

  if ((count ?? 0) >= MAX_PORTFOLIO_ITEMS) {
    return { success: false, message: `Maximum ${MAX_PORTFOLIO_ITEMS} portfolio items allowed` };
  }

  const validTypes: PortfolioItemType[] = ['room', 'repo', 'external'];
  if (!validTypes.includes(data.type)) {
    return { success: false, message: 'Invalid item type' };
  }

  const { error } = await supabase
    .from('portfolio_items')
    .insert({
      user_id: userId,
      type: data.type,
      title: data.title.trim(),
      description: data.description?.trim() ?? '',
      url: data.url.trim(),
      thumbnail_url: data.thumbnail_url?.trim() ?? null,
      position: count ?? 0,
    });

  if (error) {
    logger.error('Failed to add portfolio item', { error: error.message, userId });
    return { success: false, message: 'Failed to add item' };
  }

  return { success: true, message: 'Item added to portfolio' };
}

/**
 * Reorder portfolio items by position.
 */
export async function reorderPortfolio(
  clerkId: string,
  data: ReorderPortfolioRequest,
): Promise<{ success: boolean; message: string }> {
  const userId = await resolveDbUserId(clerkId);
  if (!userId) {
    return { success: false, message: 'User not found' };
  }

  // Verify all items belong to user
  const { data: items } = await supabase
    .from('portfolio_items')
    .select('id')
    .eq('user_id', userId);

  const userItemIds = new Set((items ?? []).map((i) => i.id));
  if (!data.item_ids.every((id) => userItemIds.has(id))) {
    return { success: false, message: 'Invalid item ID(s)' };
  }

  // Update positions in batch
  const updates = data.item_ids.map((id, index) =>
    supabase.from('portfolio_items').update({ position: index }).eq('id', id).eq('user_id', userId)
  );

  const results = await Promise.all(updates);
  const hasError = results.some((r) => r.error);

  if (hasError) {
    logger.error('Failed to reorder portfolio', { userId });
    return { success: false, message: 'Failed to reorder items' };
  }

  return { success: true, message: 'Portfolio reordered' };
}

/**
 * Update a portfolio item.
 */
export async function updatePortfolioItem(
  clerkId: string,
  data: PortfolioItemUpdateRequest,
): Promise<{ success: boolean; message: string }> {
  const userId = await resolveDbUserId(clerkId);
  if (!userId) {
    return { success: false, message: 'User not found' };
  }

  const { id, ...updates } = data;
  if (!id) {
    return { success: false, message: 'Item ID required' };
  }

  // Verify ownership
  const { data: item } = await supabase
    .from('portfolio_items')
    .select('id')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle();

  if (!item) {
    return { success: false, message: 'Item not found' };
  }

  const updateData: Record<string, unknown> = {};
  if (updates.type) updateData.type = updates.type;
  if (updates.title !== undefined) updateData.title = updates.title.trim();
  if (updates.description !== undefined) updateData.description = updates.description.trim();
  if (updates.url !== undefined) updateData.url = updates.url.trim();
  if (updates.thumbnail_url !== undefined) updateData.thumbnail_url = updates.thumbnail_url?.trim() ?? null;

  if (Object.keys(updateData).length === 0) {
    return { success: false, message: 'No fields to update' };
  }

  const { error } = await supabase
    .from('portfolio_items')
    .update(updateData)
    .eq('id', id)
    .eq('user_id', userId);

  if (error) {
    logger.error('Failed to update portfolio item', { error: error.message, userId });
    return { success: false, message: 'Failed to update item' };
  }

  return { success: true, message: 'Item updated' };
}

/**
 * Delete a portfolio item.
 */
export async function deletePortfolioItem(
  clerkId: string,
  itemId: string,
): Promise<{ success: boolean; message: string }> {
  const userId = await resolveDbUserId(clerkId);
  if (!userId) {
    return { success: false, message: 'User not found' };
  }

  const { error } = await supabase
    .from('portfolio_items')
    .delete()
    .eq('id', itemId)
    .eq('user_id', userId);

  if (error) {
    logger.error('Failed to delete portfolio item', { error: error.message, userId });
    return { success: false, message: 'Failed to delete item' };
  }

  return { success: true, message: 'Item deleted' };
}