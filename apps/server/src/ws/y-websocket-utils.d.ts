/**
 * Ambient declarations for `y-websocket/bin/utils`.
 *
 * The package ships no types for this subpath (only `./bin/utils.cjs`).
 * We declare the two symbols Kodepad uses so `moduleResolution: bundler`
 * can type-check imports of it.
 */
declare module 'y-websocket/bin/utils' {
  import type { IncomingMessage } from 'node:http';
  import type { WebSocket } from 'ws';
  import * as Y from 'yjs';

  interface SetupOptions {
    docName?: string;
    gc?: boolean;
  }

  export class WSSharedDoc extends Y.Doc {
    name: string;
    conns: Map<WebSocket, Set<number>>;
    awareness: import('y-protocols/awareness').Awareness;
  }

  export const docs: Map<string, WSSharedDoc>;

  /**
   * Get (or lazily create) the shared doc registered under `docname`.
   * This is what `setupWSConnection` calls internally, so pre-seeding a room's
   * doc through this function guarantees the connection resolves to the same
   * object — a plain `Y.Doc` placed in `docs` would lack `conns`/`awareness`.
   */
  export function getYDoc(docname: string, gc?: boolean): WSSharedDoc;

  export function setupWSConnection(
    conn: WebSocket,
    req: IncomingMessage,
    opts?: SetupOptions,
  ): void;
}
