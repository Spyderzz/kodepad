/**
 * Stdio transport factory for MCP tool servers.
 *
 * Spawns a subprocess and communicates over stdin/stdout. Used for the optional
 * GitHub tool server (`npx @modelcontextprotocol/server-github`).
 *
 * Security invariants:
 * 1. The env allowlist is explicit — no Supabase, Clerk, or Gemini keys reach
 *    the subprocess. Only `GITHUB_TOKEN` and the safe defaults from
 *    `getDefaultEnvironment()` are passed.
 * 2. `StdioServerParameters` has no `shell` field; the SDK spawns with
 *    `shell: false` deliberately, preventing shell injection via arguments.
 * 3. Write tools are hidden via the deny list — a read-only posture over a
 *    read/write server.
 * 4. Per-call timeout uses `RequestOptions.timeout`, not `Promise.race`, so
 *    there is no timer leak.
 */

import {
  StdioClientTransport,
  getDefaultEnvironment,
} from '@modelcontextprotocol/sdk/client/stdio.js';
import type { StdioServerParameters } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { config } from '../../../lib/config.js';
import { logger } from '../../../lib/logger.js';

/**
 * Environment variables that may be forwarded to the subprocess.
 *
 * Only the safe OS-level defaults from `getDefaultEnvironment()` (PATH, HOME,
 * USER, etc.) plus the explicit pass-through keys listed here. Anything else —
 * SUPABASE_SERVICE_ROLE_KEY, CLERK_SECRET_KEY, GEMINI_API_KEY — stays in the
 * host process.
 */
const PASSTHROUGH_KEYS = ['GITHUB_TOKEN'] as const;

/**
 * Tools that perform writes. Hidden from the model entirely so the host
 * maintains a read-only posture over a read/write server.
 */
const GITHUB_WRITE_DENY_LIST = [
  'create_or_update_file',
  'push_files',
  'create_pull_request',
  'create_branch',
  'delete_file',
  'update_pull_request',
  'merge_pull_request',
  'add_comment',
  'update_comment',
  'delete_comment',
  'create_repository',
  'fork_repository',
  'create_issue',
  'update_issue',
];

/**
 * Build the environment object for the subprocess.
 *
 * Starts from the SDK's safe defaults and adds only the pass-through keys that
 * are actually set in the host process. A key that is not set is not forwarded
 * — an empty string would still leak the key name.
 */
function buildEnv(): Record<string, string> {
  const base = getDefaultEnvironment();
  for (const key of PASSTHROUGH_KEYS) {
    const value = process.env[key];
    if (value) {
      base[key] = value;
    }
  }
  return base;
}

/**
 * Extract a redacted endpoint string from the parameters.
 *
 * Returns origin + path only — never credentials, query strings, or argv.
 * The subprocess command and args are not user-facing and could leak token
 * names, so they are not included.
 */
function redactedEndpoint(params: StdioServerParameters): string {
  return `stdio:${params.command}`;
}

/**
 * Create a stdio transport for the GitHub tool server.
 *
 * The transport spawns `npx @modelcontextprotocol/server-github` with a strict
 * env allowlist and a deny list that hides all write operations. The caller
 * should pass the returned transport to `mcpManager.registerTransport()`.
 *
 * @returns The transport and metadata needed for registration.
 * @throws Never — errors during construction are caught by the caller
 *   (`init.ts`), which marks the server as disabled.
 */
export function createGithubStdioTransport(): {
  transport: Transport;
  endpoint: string;
  denyList: string[];
} {
  const command = 'npx';
  const args = ['-y', '@modelcontextprotocol/server-github'];

  const params: StdioServerParameters = {
    command,
    args,
    env: buildEnv(),
    stderr: 'pipe', // Capture stderr for diagnostics; do not inherit.
  };

  const transport = new StdioClientTransport(params);

  return {
    transport,
    endpoint: redactedEndpoint(params),
    denyList: [...GITHUB_WRITE_DENY_LIST],
  };
}

/**
 * Create a stdio transport for an arbitrary command.
 *
 * Used for future stdio servers. The env is the same strict allowlist — only
 * OS defaults plus explicitly listed pass-through keys.
 *
 * @param command - The executable to spawn.
 * @param args - Command-line arguments.
 * @param extraPassthroughKeys - Additional env var names to forward.
 * @returns The transport and metadata needed for registration.
 */
export function createStdioTransport(
  command: string,
  args: string[],
  extraPassthroughKeys: string[] = [],
): {
  transport: Transport;
  endpoint: string;
} {
  const allPassthrough = [...PASSTHROUGH_KEYS, ...extraPassthroughKeys];
  const base = getDefaultEnvironment();
  for (const key of allPassthrough) {
    const value = process.env[key];
    if (value) {
      base[key] = value;
    }
  }

  const params: StdioServerParameters = {
    command,
    args,
    env: base,
    stderr: 'pipe',
  };

  const transport = new StdioClientTransport(params);

  return {
    transport,
    endpoint: redactedEndpoint(params),
  };
}
