/**
 * Room context reader — the data source the in-process tools read from.
 *
 * Kept separate from the tool wiring in `internalRoomServer.ts` so it is unit
 * testable on its own: a handler builds an `McpServer` from these helpers, and
 * a test calls these helpers directly.
 *
 * Truth sources, in priority order:
 * 1. The live `Y.Doc` in memory (rooms that have had an editor connect recently).
 * 2. The `file_metadata` table in Postgres (rooms that are cold — no live doc).
 *
 * The tool result annotates which source answered, so the model knows whether it
 * is looking at live state or last-known metadata.
 */
import * as Y from 'yjs';
import { redis } from '../../redis.js';
import { supabase } from '../../supabase.js';
import { getRoomState, type RoomState as RoomStateEntry } from '../../../ws/roomState.js';
import { logger } from '../../../lib/logger.js';
import { isBlocked } from '../../../services/github.js';

/** Hard cap on how many paths the tree tool reports. */
const MAX_TREE_ENTRIES = 300;
/** 64 KB — anything larger is truncated with an explicit marker. */
const MAX_FILE_CHARS = 64_000;
/** 8 KB per execution-output stream in Redis. */
const MAX_EXEC_OUTPUT = 8_000;

export interface RoomTreeEntry {
  path: string;
  language: string | null;
  /** Characters in the file's content, for the live source. */
  chars: number;
}

export interface RoomTreeResult {
  source: 'live' | 'metadata';
  files: RoomTreeEntry[];
}

export interface LastExecution {
  language: string;
  status: string;
  exit_code: number | null;
  stdout: string;
  stderr: string;
  time: string | null;
  memory: number | null;
  at: string;
}

/**
 * Normalize a VFS path the same way `normalizePath` in `services/github.ts` does,
 * so traversal attempts hit the same blocklist whether they came from a repo
 * import or from the AI context. Backslashes → forward slashes, `.` and empty
 * segments stripped, and `..` segments dropped (the join loses the parent
 * reference rather than following it).
 */
function normalizeVfsPath(input: string): string | null {
  const parts = input
    .replace(/\\/g, '/')
    .split('/')
    .filter((seg) => seg !== '' && seg !== '.');
  // `..` is dropped, not followed — we keep only the clean path tail. After the
  // filter above, `[..]` means a segment named `..`, which cannot escape.
  const cleaned = parts.filter((seg) => seg !== '..').join('/');
  return cleaned.length === 0 ? null : cleaned;
}

/**
 * Return the room tree from the live Y.Doc VFS map, or from Postgres metadata
 * when the room is cold. Blocked paths are filtered from both sources.
 *
 * Async because the cold-room fallback queries the database; the warm-room
 * branch is synchronous but the caller already awaits the function.
 */
export async function getRoomTree(roomNanoid: string): Promise<RoomTreeResult> {
  const roomState = getRoomState(roomNanoid);

  if (roomState) {
    const files = collectLiveTree(roomState);
    return { source: 'live', files };
  }

  // Cold room: fall back to file_metadata rows.
  return { source: 'metadata', files: await getRoomTreeFromDb(roomNanoid) };
}

/** Walk a live Y.Doc's VFS map and yield unblocked entries. */
function collectLiveTree(roomState: RoomStateEntry): RoomTreeEntry[] {
  const vfs = roomState.yDoc.getMap('vfs') as unknown as Map<string, Y.Text>;
  const files: RoomTreeEntry[] = [];

  for (const [path, yText] of vfs.entries()) {
    if (isBlocked(path)) continue;
    const chars =
      yText instanceof Y.Text ? yText.length : String(yText ?? '').length;
    files.push({ path, language: null, chars });
    if (files.length >= MAX_TREE_ENTRIES) break;
  }

  // Single-file legacy fallback: rooms that predate the VFS store their code in
  // the `code` Y.Text. Surface it as the tree's only entry.
  if (files.length === 0) {
    const single = roomState.yDoc.getText('code');
    if (single && single.length > 0) {
      files.push({ path: 'main', language: null, chars: single.length });
    }
  }

  return files;
}

/** The Postgres-backed fallback when no live Y.Doc exists. */
async function getRoomTreeFromDb(roomNanoid: string): Promise<RoomTreeEntry[]> {
  // Resolve the room ID from the nanoid, then read file_metadata rows. The
  // metadata table is keyed by `room_id` (UUID), so a lookup is unavoidable —
  // but it is a single indexed read on the nanoid unique key.
  const { data: room, error: roomErr } = await supabase
    .from('rooms')
    .select('id')
    .eq('nanoid', roomNanoid)
    .maybeSingle();

  if (roomErr || !room) {
    logger.debug('MCP: cold room lookup failed', {
      roomNanoid,
      error: roomErr?.message,
    });
    return [];
  }

  const { data, error } = await supabase
    .from('file_metadata')
    .select('path, language')
    .eq('room_id', room.id)
    .order('path', { ascending: true })
    .limit(MAX_TREE_ENTRIES);

  if (error || !data) {
    logger.debug('MCP: cold room tree lookup failed', {
      roomNanoid,
      error: error?.message,
    });
    return [];
  }

  return data
    .filter((row) => !isBlocked(row.path))
    .map((row) => ({
      path: row.path,
      language: row.language ?? null,
      // Cold metadata has no live char count; report zero so the tool still returns
      // a well-typed entry.
      chars: 0,
    }));
}

/**
 * Read a file's content from the live Y.Doc. Returns `null` when the file does
 * not exist or is blocked.
 */
export function readRoomFile(roomNanoid: string, rawPath: string): string | null {
  const normalized = normalizeVfsPath(rawPath);
  if (normalized === null || isBlocked(normalized)) return null;

  const roomState = getRoomState(roomNanoid);
  if (!roomState) return null;

  const vfs = roomState.yDoc.getMap('vfs') as unknown as Map<string, Y.Text>;
  const yText = vfs.get(normalized);
  if (yText instanceof Y.Text) {
    return truncate(yText.toString());
  }

  // Single-file legacy fallback.
  if (normalized === 'code' || normalized === 'main') {
    const single = roomState.yDoc.getText('code');
    if (single && single.length > 0) return truncate(single.toString());
  }

  return null;
}

/** Cut content at the ceiling with a visible truncation marker. */
function truncate(text: string): string {
  if (text.length <= MAX_FILE_CHARS) return text;
  return `${text.slice(0, MAX_FILE_CHARS)}\n\n[truncated — file exceeds 64 KB]`;
}

/**
 * Read the last execution output for a room from Redis. Returns `null` when no
 * run has been recorded within the TTL.
 */
export async function getLastExecution(
  roomNanoid: string,
): Promise<LastExecution | null> {
  const raw = await redis.get(`execution:last:${roomNanoid}`);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as LastExecution;
  } catch {
    return null;
  }
}

/**
 * Build a redacted summary string for an invocation — used by the audit trail.
 * Never includes raw arguments that could carry user code.
 */
export function summarizeInvocation(tool: string, args: Record<string, unknown>): string {
  if (tool === 'get_room_file_tree') return 'listing room file tree';
  if (tool === 'get_last_execution_output') return 'reading last execution output';
  // read_room_file carries a path argument — redact it behind just the basename so
  // a published audit report does not echo directory structure verbatim.
  if (tool === 'read_room_file') {
    const path = typeof args?.path === 'string' ? args.path : '';
    const base = path.replace(/^.*\//, '');
    return `reading file ${base || '<invalid path>'}`;
  }
  return tool;
}
