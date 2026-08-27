/**
 * GitHub Import Service
 *
 * Public repo import via GitHub API (Octokit).
 * Fetches file tree and contents, populates room VFS.
 * Caches file tree in Redis (5-min TTL).
 * Filters blocked files.
 */
import { Octokit } from '@octokit/rest';
import { config } from '../lib/config.js';
import { redis } from './redis.js';
import { supabase } from './supabase.js';
import { logger } from '../lib/logger.js';

let octokit: Octokit;
function getClient(): Octokit {
  if (!octokit) {
    octokit = new Octokit({
      auth: config.github.token || undefined,
    });
  }
  return octokit;
}

// ─── Blocked files ─────────────────────────────────────────
//
// Every pattern anchors to a path-segment boundary — `(^|\/)` — rather than to
// the start of the whole path. A pattern anchored with a bare `^` only ever
// matches a file at the repo root, so `/^\.env/` let `apps/server/.env` and
// `config/.env.local` through: exactly where real projects keep their secrets.
// The suffix patterns (`\.pem$` and friends) match anywhere by design.

const BLOCKED_PATTERNS = [
  // Environment / secret material
  /(^|\/)\.env(\..+)?$/i,
  /(^|\/)\.envrc$/i,
  /(^|\/)secrets?\./i,
  /(^|\/)credentials(\.[^/]+)?$/i,
  /(^|\/)\.npmrc$/i,
  /(^|\/)\.netrc$/i,
  /(^|\/)\.pypirc$/i,
  /(^|\/)\.htpasswd$/i,

  // Private keys
  /(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
  /\.pem$/i, /\.key$/i, /\.p12$/i, /\.pfx$/i, /\.keystore$/i, /\.jks$/i,

  // Build output and vendored dependencies — noise, not secrets.
  /(^|\/)node_modules\//, /(^|\/)\.git\//,
  /(^|\/)dist\//, /(^|\/)build\//, /(^|\/)\.next\//,
];

/**
 * Normalize a repo-relative path before matching it against the blocklist.
 * Backslashes, duplicate slashes, and `.` segments would otherwise let a caller
 * name the same file with a spelling no pattern matches.
 */
function normalizePath(p: string): string {
  return p
    .replace(/\\/g, '/')
    .split('/')
    .filter((seg) => seg !== '' && seg !== '.')
    .join('/');
}

function isBlocked(path: string): boolean {
  const normalized = normalizePath(path);
  return BLOCKED_PATTERNS.some((p) => p.test(normalized));
}

// ─── Cache keys ─────────────────────────────────────────────

function treeCacheKey(owner: string, repo: string, ref: string): string {
  return `cache:github:tree:${owner}:${repo}:${ref}`;
}

function visibilityCacheKey(owner: string, repo: string): string {
  return `cache:github:visibility:${owner}:${repo}`;
}

const TREE_TTL = 300; // 5 minutes
const VISIBILITY_TTL = 300; // 5 minutes — bounds exposure if a repo flips private

const NOT_FOUND_ERROR = 'Repository not found. Check the URL and ensure it is public.';
const RATE_LIMIT_ERROR = 'GitHub API rate limit exceeded. Try again later.';
const PRIVATE_REPO_ERROR = 'Only public repositories can be imported.';

// ─── Public-repo enforcement ────────────────────────────────

/**
 * Confirm a repo is public before any of its content is fetched.
 *
 * Octokit authenticates with the *server's* `GITHUB_TOKEN`. Without this gate,
 * a caller could name any private repo that token can read and have the server
 * proxy its contents back — the token's scope silently becomes the caller's.
 *
 * Returns `null` when the repo is public, or an error object to propagate.
 */
async function assertPublicRepo(owner: string, repo: string): Promise<{ error: string } | null> {
  const cacheKey = visibilityCacheKey(owner, repo);

  try {
    const cached = await redis.get(cacheKey);
    if (cached === 'public') return null;
    if (cached === 'private') return { error: PRIVATE_REPO_ERROR };
  } catch (err) {
    // Cache unavailable — fall through to a live check rather than failing open.
    logger.warn('GitHub visibility cache read failed', { error: (err as Error).message });
  }

  try {
    const { data } = await getClient().repos.get({ owner, repo });
    const isPublic = data.private === false;

    try {
      await redis.set(cacheKey, isPublic ? 'public' : 'private', 'EX', VISIBILITY_TTL);
    } catch {
      /* cache write is best-effort */
    }

    return isPublic ? null : { error: PRIVATE_REPO_ERROR };
  } catch (err) {
    const msg = (err as Error).message;
    logger.warn('GitHub visibility check failed', { error: msg, repo: `${owner}/${repo}` });

    // A private repo the token cannot see is indistinguishable from a missing
    // one, and GitHub returns 404 for both — so both land here.
    if (msg.includes('Not Found')) return { error: NOT_FOUND_ERROR };
    if (msg.includes('rate limit')) return { error: RATE_LIMIT_ERROR };

    // Any other failure means visibility is unknown. Refuse rather than proceed.
    return { error: 'Unable to verify repository visibility. Try again later.' };
  }
}

// ─── Parse GitHub URL ───────────────────────────────────────

interface RepoInfo {
  owner: string;
  repo: string;
}

// GitHub restricts owner and repo names to this character set. Validating here
// keeps `..`, path separators, and encoded bytes out of the API path we build.
const NAME_RE = /^[A-Za-z0-9._-]+$/;

function isValidName(name: string): boolean {
  // An all-dots name passes NAME_RE but is a traversal segment, never a repo.
  return NAME_RE.test(name) && !/^\.+$/.test(name);
}

function parseRepoUrl(url: string): RepoInfo | null {
  // Supports: https://github.com/owner/repo, owner/repo
  const httpsMatch = url.match(/github\.com\/([^/]+)\/([^/\s#?]+)/);
  if (httpsMatch) {
    // Anchored: a bare `.replace('.git', '')` strips the first match anywhere,
    // turning a repo named `awesome.gitops` into `awesomeops`.
    const owner = httpsMatch[1];
    const repo = httpsMatch[2].replace(/\.git$/, '');
    return isValidName(owner) && isValidName(repo) ? { owner, repo } : null;
  }

  const shortMatch = url.match(/^([\w.-]+)\/([\w.-]+)$/);
  if (shortMatch) {
    const [, owner, repo] = shortMatch;
    return isValidName(owner) && isValidName(repo) ? { owner, repo } : null;
  }

  return null;
}

// ─── Public API ─────────────────────────────────────────────

/**
 * Fetch the file tree for a GitHub repo.
 * Returns lazy-loaded tree (metadata only).
 */
export async function getRepoTree(
  repoUrl: string,
  branch?: string,
): Promise<{ path: string; type: 'tree' | 'blob'; size?: number }[] | { error: string }> {
  const info = parseRepoUrl(repoUrl);
  if (!info) return { error: 'Invalid GitHub URL. Use owner/repo or full GitHub URL.' };

  // Gate before the cache read: no path may return content for an unverified repo.
  const visibility = await assertPublicRepo(info.owner, info.repo);
  if (visibility) return visibility;

  const ref = branch || 'HEAD';

  // Check cache
  const cached = await redis.get(treeCacheKey(info.owner, info.repo, ref));
  if (cached) {
    try { return JSON.parse(cached); } catch { /* ignore cache corruption */ }
  }

  try {
    const client = getClient();
    const { data: refData } = await client.git.getRef({
      owner: info.owner,
      repo: info.repo,
      ref: `heads/${ref === 'HEAD' ? 'main' : ref}`,
    });

    const sha = refData.object.sha;

    // Fetch entire tree recursively
    const { data: treeData } = await client.git.getTree({
      owner: info.owner,
      repo: info.repo,
      tree_sha: sha,
      recursive: '1',
    });

    const files = treeData.tree
      .filter((item) => item.type === 'blob' && !isBlocked(item.path ?? ''))
      .map((item) => ({
        path: item.path ?? '',
        type: 'blob' as const,
        size: item.size,
      }));

    // Cache
    await redis.set(treeCacheKey(info.owner, info.repo, ref), JSON.stringify(files), 'EX', TREE_TTL);

    return files;
  } catch (err) {
    const msg = (err as Error).message;
    logger.error('GitHub tree fetch error', { error: msg, repo: repoUrl });

    if (msg.includes('Not Found')) return { error: NOT_FOUND_ERROR };
    if (msg.includes('rate limit')) return { error: RATE_LIMIT_ERROR };

    return { error: `Failed to fetch repository: ${msg}` };
  }
}

/**
 * Fetch the content of a single file from a GitHub repo.
 */
export async function getFileContent(
  repoUrl: string,
  path: string,
  branch?: string,
): Promise<string | { error: string }> {
  const info = parseRepoUrl(repoUrl);
  if (!info) return { error: 'Invalid GitHub URL' };

  if (isBlocked(path)) return { error: 'File is blocked from import' };

  const visibility = await assertPublicRepo(info.owner, info.repo);
  if (visibility) return visibility;

  try {
    const client = getClient();
    const ref = branch || 'main';

    const { data } = await client.repos.getContent({
      owner: info.owner,
      repo: info.repo,
      path,
      ref,
    });

    if ('content' in data && data.content) {
      return Buffer.from(data.content, 'base64').toString('utf-8');
    }

    return { error: 'File is binary or too large' };
  } catch (err) {
    const msg = (err as Error).message;
    logger.error('GitHub file fetch error', { error: msg, path });
    return { error: `Failed to fetch file: ${msg}` };
  }
}

/**
 * Import a repo into a room — fetches tree and stores import metadata.
 */
export async function importRepo(
  roomId: string,
  repoUrl: string,
  branch?: string,
): Promise<{ files: { path: string }[] } | { error: string }> {
  const info = parseRepoUrl(repoUrl);
  if (!info) return { error: 'Invalid GitHub URL' };

  const tree = await getRepoTree(repoUrl, branch);
  if ('error' in tree) return tree;

  // Store import metadata in room
  const { error: updateError } = await supabase
    .from('rooms')
    .update({
      github_repo_url: repoUrl,
      github_repo_branch: branch || 'main',
      github_repo_sha: info.repo,
    })
    .eq('id', roomId);

  if (updateError) {
    logger.error('Failed to update room with GitHub metadata', { error: updateError.message });
  }

  // Create file_metadata entries for all files
  const fileEntries = tree.map((f) => ({
    room_id: roomId,
    path: f.path,
    language: detectLanguage(f.path),
  }));

  // Batch insert in chunks of 50
  const CHUNK_SIZE = 50;
  for (let i = 0; i < fileEntries.length; i += CHUNK_SIZE) {
    const chunk = fileEntries.slice(i, i + CHUNK_SIZE);
    const { error: insertError } = await supabase
      .from('file_metadata')
      .upsert(chunk, { onConflict: 'room_id,path' });

    if (insertError) {
      logger.error('Failed to insert file metadata during import', { error: insertError.message });
    }
  }

  logger.info('GitHub repo imported', { room_id: roomId, repo: repoUrl, files: fileEntries.length });

  return { files: fileEntries.map((f) => ({ path: f.path })) };
}

function detectLanguage(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  const langMap: Record<string, string> = {
    ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript',
    py: 'python', rs: 'rust', go: 'go', java: 'java',
    rb: 'ruby', php: 'php', cs: 'csharp', cpp: 'cpp', c: 'c',
    json: 'json', md: 'markdown', html: 'html', css: 'css',
  };
  return langMap[ext] ?? 'plaintext';
}

export { parseRepoUrl, BLOCKED_PATTERNS, isBlocked };
