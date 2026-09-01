/**
 * In-process MCP server: the room's own context, no network, no subprocess.
 *
 * This is the one MCP server that is always on when `config.mcp.enabled` is true.
 * It answers three read-only questions about the room the request came from:
 * - what files exist here?
 * - what's inside one of them?
 * - what did the last code run output?
 *
 * Room identity is never a declared parameter. The manager injects it from the
 * authenticated request, so the model has no way to name a different room.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getRoomTree, readRoomFile, getLastExecution } from './roomContext.js';
import type { RoomTreeResult, LastExecution } from './roomContext.js';

/** Shape of the `extra` argument MCP handlers receive — we only touch `_meta`. */
interface McpExtra {
  _meta?: Record<string, unknown>;
}

/** Extract the room nanoid that the host injected into the request `_meta`. */
function roomNanoidFromExtra(extra: McpExtra): string | undefined {
  const value = extra._meta?.roomNanoid;
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/**
 * Build a fresh in-process server. Called once at startup when MCP is enabled.
 *
 * The server object is handed to `McpManager.registerInProcessServer`, which
 * links it to a client over an in-memory transport and lists its tools.
 */
export function createInternalRoomServer(): McpServer {
  const server = new McpServer(
    { name: 'kodepad-room-context', version: '0.1.0' },
    { capabilities: { tools: {} } },
  );

  // The tree tool has no declared parameters; `roomNanoid` is injected by the
  // manager into the request `_meta`. Listing the tree is always safe — it
  // returns paths and sizes only, never content.
  server.registerTool(
    'get_room_file_tree',
    {
      description:
        'List the files in this room with their language and character count. ' +
        'The result notes whether the tree was read from the live editor state or ' +
        'from the last-known database snapshot.',
      title: 'Room File Tree',
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (extra) => {
      const roomNanoid = roomNanoidFromExtra(extra);
      if (!roomNanoid) {
        return {
          content: [{ type: 'text', text: 'No room context was provided.' }],
          isError: true,
        };
      }

      const tree: RoomTreeResult = await getRoomTree(roomNanoid);
      const text = JSON.stringify(
        {
          source: tree.source,
          files: tree.files.map((f) => ({ path: f.path, language: f.language, chars: f.chars })),
        },
        null,
        2,
      );
      return { content: [{ type: 'text', text }] };
    },
  );

  // Reads a single file. The `path` parameter is visible to the model; `roomNanoid`
  // is injected. The reader applies the github.ts blocklist before returning content.
  server.registerTool(
    'read_room_file',
    {
      description:
        'Read the current contents of a file in the room. The path is ' +
        'validated against the room blocklist — secret files, node_modules, and ' +
        'traversal attempts are refused.',
      title: 'Read Room File',
      inputSchema: z.object({
        path: z.string().min(1).describe('Path of the file to read, relative to the room root.'),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args, extra) => {
      const roomNanoid = roomNanoidFromExtra(extra);
      if (!roomNanoid) {
        return {
          content: [{ type: 'text', text: 'No room context was provided.' }],
          isError: true,
        };
      }

      const content = readRoomFile(roomNanoid, args.path);
      if (content === null) {
        // Surface the tree so the model can correct itself rather than guessing.
        const tree = await getRoomTree(roomNanoid);
        const paths = tree.files.map((f) => f.path).join('\n');
        const text = `File not found or blocked: ${args.path}. Available paths:\n${paths || '(none)'}`;
        return { content: [{ type: 'text', text }], isError: true };
      }

      return { content: [{ type: 'text', text: content }] };
    },
  );

  // The last execution output. No declared parameters; `roomNanoid` is injected.
  server.registerTool(
    'get_last_execution_output',
    {
      description:
        'Read the stdout, stderr, exit code, and status of the last code run in ' +
        'this room. Returns a clear message if no run has been recorded recently.',
      title: 'Last Execution Output',
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (extra) => {
      const roomNanoid = roomNanoidFromExtra(extra);
      if (!roomNanoid) {
        return {
          content: [{ type: 'text', text: 'No room context was provided.' }],
          isError: true,
        };
      }

      const exec: LastExecution | null = await getLastExecution(roomNanoid);
      if (!exec) {
        return {
          content: [{
            type: 'text',
            text: 'No execution has been recorded for this room in the last hour.',
          }],
        };
      }

      const ageMin = Math.round((Date.now() - new Date(exec.at).getTime()) / 60_000);
      const text = [
        `Language: ${exec.language}`,
        `Status: ${exec.status}`,
        `Exit code: ${exec.exit_code ?? 'n/a'}`,
        `CPU time: ${exec.time ?? 'n/a'}`,
        `Memory: ${exec.memory ? `${exec.memory} KB` : 'n/a'}`,
        `Recorded: ${ageMin} minute(s) ago`,
        '',
        '--- stdout ---',
        exec.stdout || '(empty)',
        '',
        '--- stderr ---',
        exec.stderr || '(empty)',
      ].join('\n');

      return { content: [{ type: 'text', text }] };
    },
  );

  return server;
}
