/**
 * HTTP/SSE transport factory for MCP tool servers.
 *
 * Connects to remote MCP servers over Streamable HTTP, with automatic fallback
 * to SSE for older servers. Used for the optional Context7 docs server.
 *
 * Security invariants:
 * 1. `getStatus()` returns redacted URLs (origin + path only) — no query
 *    strings, no auth headers, no tokens.
 * 2. Per-call timeout uses `RequestOptions.timeout`, not `Promise.race`.
 * 3. The endpoint URL is configurable via `MCP_CONTEXT7_URL` so an instance
 *    can point at a self-hosted docs MCP.
 */

import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { config } from '../../../lib/config.js';
import { logger } from '../../../lib/logger.js';

/**
 * Extract a redacted endpoint string from a URL.
 *
 * Returns origin + path only — never query strings, auth headers, or tokens.
 */
export function redactUrl(raw: string): string {
  try {
    const url = new URL(raw);
    return `${url.origin}${url.pathname}`;
  } catch {
    return 'invalid-url';
  }
}

/**
 * Try to connect using Streamable HTTP first, then fall back to SSE.
 *
 * The Streamable HTTP transport is the modern MCP transport (POST + SSE).
 * Older servers only support the legacy SSE transport. The fallback tries SSE
 * if Streamable HTTP fails during the handshake.
 *
 * @param url - The MCP server endpoint URL.
 * @returns A connected transport.
 * @throws If both transports fail to connect.
 */
async function connectWithFallback(url: string): Promise<Transport> {
  const parsedUrl = new URL(url);

  // Try Streamable HTTP first.
  try {
    const transport = new StreamableHTTPClientTransport(parsedUrl, {
      requestInit: {
        headers: {
          'Accept': 'application/json, text/event-stream',
        },
      },
    });
    // start() will throw if the server doesn't support Streamable HTTP.
    await transport.start();
    logger.debug('MCP HTTP: connected via Streamable HTTP', { url: redactUrl(url) });
    return transport;
  } catch (err) {
    const msg = (err as Error).message ?? 'unknown error';
    logger.debug('MCP HTTP: Streamable HTTP failed, trying SSE fallback', {
      url: redactUrl(url),
      error: msg,
    });
  }

  // Fallback to SSE transport.
  try {
    const transport = new SSEClientTransport(parsedUrl, {
      eventSourceInit: {
        fetch: globalThis.fetch,
      },
    });
    await transport.start();
    logger.debug('MCP HTTP: connected via SSE fallback', { url: redactUrl(url) });
    return transport;
  } catch (err) {
    const msg = (err as Error).message ?? 'unknown error';
    throw new Error(
      `Failed to connect to MCP server at ${redactUrl(url)}: ` +
      `Streamable HTTP failed, SSE fallback also failed: ${msg}`,
    );
  }
}

/**
 * Create an HTTP transport for the Context7 docs server.
 *
 * The transport tries Streamable HTTP first and falls back to SSE. The
 * endpoint URL is configurable via `MCP_CONTEXT7_URL`.
 *
 * @returns The transport and metadata needed for registration.
 * @throws If the URL is invalid or both transports fail to connect.
 */
export function createContext7HttpTransport(): {
  transport: Transport;
  endpoint: string;
} {
  const url = config.mcp.context7_url;
  const endpoint = redactUrl(url);

  // The actual connection happens when the transport is passed to
  // mcpManager.registerTransport(), which calls client.connect(transport).
  // We return a lazy wrapper that connects on first use.
  const lazyTransport: Transport = {
    onclose: undefined,
    onerror: undefined,
    onmessage: undefined,

    async start() {
      const real = await connectWithFallback(url);
      // Proxy all events from the real transport to our wrapper.
      real.onclose = () => this.onclose?.();
      real.onerror = (e) => this.onerror?.(e);
      real.onmessage = (m) => this.onmessage?.(m);
      // Replace all methods on this object with the real transport's methods.
      this.start = real.start.bind(real);
      this.send = real.send.bind(real);
      this.close = real.close.bind(real);
    },

    async send() {
      throw new Error('Transport not connected — start() must complete first');
    },

    async close() {
      // No-op before connection.
    },
  };

  return { transport: lazyTransport, endpoint };
}

/**
 * Create an HTTP transport for an arbitrary URL.
 *
 * Used for future HTTP/SSE servers. Same fallback behavior as Context7.
 *
 * @param url - The MCP server endpoint URL.
 * @returns The transport and metadata needed for registration.
 */
export function createHttpTransport(url: string): {
  transport: Transport;
  endpoint: string;
} {
  const endpoint = redactUrl(url);

  const lazyTransport: Transport = {
    onclose: undefined,
    onerror: undefined,
    onmessage: undefined,

    async start() {
      const real = await connectWithFallback(url);
      real.onclose = () => this.onclose?.();
      real.onerror = (e) => this.onerror?.(e);
      real.onmessage = (m) => this.onmessage?.(m);
      this.start = real.start.bind(real);
      this.send = real.send.bind(real);
      this.close = real.close.bind(real);
    },

    async send() {
      throw new Error('Transport not connected — start() must complete first');
    },

    async close() {
      // No-op before connection.
    },
  };

  return { transport: lazyTransport, endpoint };
}
