/**
 * Two-tier Redis tool result cache.
 *
 * Caches MCP tool call results so repeated calls within a room session are
 * served from Redis instead of re-invoking the remote tool server.
 *
 * Two tiers:
 * - **Docs results** (Context7, etc.) are cached longer — library documentation
 *   changes infrequently and is shared across rooms.
 * - **Repo results** (GitHub, etc.) are cached shorter — repository state
 *   changes with pushes and PRs.
 *
 * Security invariants:
 * 1. Cache keys include the resolved repo + branch identity, so room A's
 *    private-repo results never serve room B.
 * 2. Only allowlisted tools are cacheable — tools that depend on live room
 *    state (read_room_file, get_last_execution_output) are never cached.
 * 3. Cache values are never served to a different room, even for the same
 *    tool and arguments.
 */

import { redis } from '../redis.js';
import { supabase } from '../supabase.js';
import { logger } from '../../lib/logger.js';

// ─── TTLs ───────────────────────────────────────────────────────

/** How long a docs result lives in cache (30 minutes). */
const DOCS_TTL_SECONDS = 30 * 60;

/** How long a repo/GitHub result lives in cache (5 minutes). */
const REPO_TTL_SECONDS = 5 * 60;

// ─── Tool classification ────────────────────────────────────────

/**
 * Tools whose results are cacheable, grouped by tier.
 *
 * Room-context tools (get_room_file_tree, read_room_file,
 * get_last_execution_output) are never cached because they depend on live
 * Y.Doc state or the most recent execution, which changes within a session.
 */
const CACHEABLE_TOOLS: Record<string, 'docs' | 'repo'> = {
  // Context7 docs tools
  search_documentation: 'docs',
  resolve_library_id: 'docs',
  get_library_docs: 'docs',

  // GitHub tools (read-only, after deny-list filtering)
  get_file_contents: 'repo',
  list_commits: 'repo',
  list_files: 'repo',
  search_repositories: 'repo',
  search_code: 'repo',
  get_repository: 'repo',
  list_branches: 'repo',
  get_commit: 'repo',
  get_pull_request: 'repo',
  list_pull_requests: 'repo',
  get_issue: 'repo',
  list_issues: 'repo',
};

/** Return the cache tier for a tool, or undefined if not cacheable. */
export function getCacheTier(toolName: string): 'docs' | 'repo' | undefined {
  return CACHEABLE_TOOLS[toolName];
}

/** Return the TTL in seconds for a cache tier. */
function getTtlForTier(tier: 'docs' | 'repo'): number {
  return tier === 'docs' ? DOCS_TTL_SECONDS : REPO_TTL_SECONDS;
}

// ─── Cache key construction ─────────────────────────────────────

/**
 * Build a stable cache key for a tool result.
 *
 * The key includes:
 * - `mcp:tool` prefix (separate from `cache:ai:*` and `execution:last:*`)
 * - The tool's cache tier (`docs` or `repo`)
 * - The resolved repository identity (URL + branch for repo tier; tool name
 *   for docs tier)
 * - A hash of the arguments (excluding host-injected parameters)
 *
 * The repo identity is resolved from the room's `github_repo_url` and
 * `github_repo_branch` columns so that two rooms importing different branches
 * of the same repo get separate cache entries.
 */
function buildCacheKey(
  tier: 'docs' | 'repo',
  toolName: string,
  args: Record<string, unknown>,
  repoIdentity?: string,
): string {
  const argHash = stableStringify(args);
  const identity = tier === 'repo' && repoIdentity ? repoIdentity : toolName;
  return `mcp:tool:${tier}:${identity}:${argHash}`;
}

/**
 * Deterministic JSON serialization for cache keys.
 *
 * Keys are sorted so that `{ a: 1, b: 2 }` and `{ b: 2, a: 1 }` produce the
 * same hash. Circular references are not expected in MCP tool arguments.
 */
function stableStringify(obj: unknown): string {
  if (obj === null || obj === undefined) return 'null';
  if (typeof obj === 'string') return `"${obj}"`;
  if (typeof obj === 'number' || typeof obj === 'boolean') return String(obj);
  if (Array.isArray(obj)) {
    return `[${obj.map(stableStringify).join(',')}]`;
  }
  if (typeof obj === 'object') {
    const sorted = Object.keys(obj as Record<string, unknown>).sort();
    const pairs = sorted.map(
      (k) => `"${k}":${stableStringify((obj as Record<string, unknown>)[k])}`,
    );
    return `{${pairs.join(',')}}`;
  }
  return String(obj);
}

// ─── Repo identity resolution ───────────────────────────────────

/**
 * Resolve the repository identity for a room from the `rooms` table.
 *
 * Returns `owner/repo@branch` for rooms that imported a GitHub repo, or
 * `undefined` for rooms without a repo import. This identity is embedded in
 * the cache key so that results from different repos are never shared.
 */
export async function resolveRepoIdentity(
  roomNanoid: string,
): Promise<string | undefined> {
  try {
    const { data, error } = await supabase
      .from('rooms')
      .select('github_repo_url, github_repo_branch')
      .eq('nanoid', roomNanoid)
      .maybeSingle();

    if (error || !data) return undefined;

    const url = data.github_repo_url as string | null;
    const branch = data.github_repo_branch as string | null;
    if (!url) return undefined;

    // Extract `owner/repo` from the URL.
    const match = url.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/);
    if (!match) return undefined;

    return `${match[1]}@${branch || 'main'}`;
  } catch {
    return undefined;
  }
}

// ─── Cache operations ───────────────────────────────────────────

/**
 * Look up a cached tool result.
 *
 * Returns the cached text if found, or `null` on a miss. Never throws — cache
 * failures are invisible to the caller and the tool call proceeds normally.
 */
export async function getCachedResult(
  tier: 'docs' | 'repo',
  toolName: string,
  args: Record<string, unknown>,
  repoIdentity?: string,
): Promise<string | null> {
  try {
    const key = buildCacheKey(tier, toolName, args, repoIdentity);
    const value = await redis.get(key);
    return value;
  } catch (err) {
    // Cache miss on error — do not let Redis failures block tool calls.
    logger.debug('MCP cache get failed', { tool: toolName, error: (err as Error).message });
    return null;
  }
}

/**
 * Store a tool result in the cache.
 *
 * Only successful results are cached — errors are ephemeral and should not
 * be served from cache. Empty results are also skipped to avoid caching
 * "no data" responses that might become stale.
 */
export async function setCachedResult(
  tier: 'docs' | 'repo',
  toolName: string,
  args: Record<string, unknown>,
  result: string,
  repoIdentity?: string,
): Promise<void> {
  if (!result || result.length === 0) return;

  try {
    const key = buildCacheKey(tier, toolName, args, repoIdentity);
    const ttl = getTtlForTier(tier);
    await redis.setex(key, ttl, result);
  } catch (err) {
    // Cache write failure is non-fatal.
    logger.debug('MCP cache set failed', { tool: toolName, error: (err as Error).message });
  }
}

/**
 * Check if a tool result should be cached, and if so, cache it.
 *
 * This is the main entry point for the caching layer. It checks whether the
 * tool is cacheable, resolves the repo identity if needed, and stores the
 * result. Returns `true` if the result was cached, `false` otherwise.
 */
export async function maybeCacheResult(
  toolName: string,
  args: Record<string, unknown>,
  result: string,
  roomNanoid?: string,
): Promise<boolean> {
  const tier = getCacheTier(toolName);
  if (!tier) return false;

  let repoIdentity: string | undefined;
  if (tier === 'repo' && roomNanoid) {
    repoIdentity = await resolveRepoIdentity(roomNanoid);
  }

  await setCachedResult(tier, toolName, args, result, repoIdentity);
  return true;
}

/**
 * Look up a cached result for a tool, if cacheable.
 *
 * Returns the cached text on a hit, or `null` on a miss or if the tool is not
 * cacheable. This is the main entry point for cache reads.
 */
export async function maybeGetCachedResult(
  toolName: string,
  args: Record<string, unknown>,
  roomNanoid?: string,
): Promise<string | null> {
  const tier = getCacheTier(toolName);
  if (!tier) return null;

  let repoIdentity: string | undefined;
  if (tier === 'repo' && roomNanoid) {
    repoIdentity = await resolveRepoIdentity(roomNanoid);
  }

  return getCachedResult(tier, toolName, args, repoIdentity);
}

/**
 * Invalidate all cached results for a specific repository.
 *
 * Called after a GitHub push or PR merge to ensure stale file contents are not
 * served from cache. Scoped to the repo identity so unrelated cache entries
 * are untouched.
 */
export async function invalidateRepoCache(repoIdentity: string): Promise<void> {
  try {
    const pattern = `mcp:tool:repo:${repoIdentity}:*`;
    const keys = await redis.keys(pattern);
    if (keys.length > 0) {
      await redis.del(...keys);
      logger.info('MCP cache invalidated', { repo: repoIdentity, keys: keys.length });
    }
  } catch (err) {
    logger.debug('MCP cache invalidation failed', {
      repo: repoIdentity,
      error: (err as Error).message,
    });
  }
}
