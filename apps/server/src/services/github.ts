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

const BLOCKED_PATTERNS = [
  /^\.env/, /^\.env\..+/, /\.pem$/, /\.key$/,
  /^id_rsa/, /\.p12$/, /^secrets\./,
  /node_modules\//, /\.git\//, /dist\//, /\.next\//,
];

function isBlocked(path: string): boolean {
  return BLOCKED_PATTERNS.some((p) => p.test(path));
}

// ─── Cache keys ─────────────────────────────────────────────

function treeCacheKey(owner: string, repo: string, ref: string): string {
  return `cache:github:tree:${owner}:${repo}:${ref}`;
}

const TREE_TTL = 300; // 5 minutes

// ─── Parse GitHub URL ───────────────────────────────────────

interface RepoInfo {
  owner: string;
  repo: string;
}

function parseRepoUrl(url: string): RepoInfo | null {
  // Supports: https://github.com/owner/repo, owner/repo
  const httpsMatch = url.match(/github\.com\/([^/]+)\/([^/\s#?]+)/);
  if (httpsMatch) return { owner: httpsMatch[1], repo: httpsMatch[2].replace('.git', '') };

  const shortMatch = url.match(/^([\w.-]+)\/([\w.-]+)$/);
  if (shortMatch) return { owner: shortMatch[1], repo: shortMatch[2] };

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

    if (msg.includes('Not Found')) return { error: 'Repository not found. Check the URL and ensure it is public.' };
    if (msg.includes('rate limit')) return { error: 'GitHub API rate limit exceeded. Try again later.' };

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

export { parseRepoUrl, BLOCKED_PATTERNS };
