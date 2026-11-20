// Must be the first import so Sentry patches http/ws before anything loads.
import './lib/instrument.js';
import http from 'node:http';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { WebSocketServer } from 'ws';
import { config, validateConfig } from './lib/config.js';
import { logger } from './lib/logger.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import * as Sentry from '@sentry/node';
import { clerkAuth } from './middleware/auth.js';
import { rateLimit } from './middleware/rateLimit.js';
import apiRoutes from './routes/index.js';
import webhookRoutes from './routes/webhooks.js';
import { handleWsConnection } from './ws/index.js';
import { startIdleCleanup, startMasterWorker, flushAllRooms } from './ws/yjsHandler.js';
import { flushAllShadowDocs } from './services/contributions.js';
import { closePool } from './services/pgPool.js';
import { flushMessageQueue } from './ws/chatHandler.js';

const app = express();
const server = http.createServer(app);

// Anonymous callers are rate limited by `req.ip`. Behind nginx that resolves to
// the proxy's own address unless Express is told how many hops to trust, which
// would collapse every client into one bucket.
app.set('trust proxy', config.trust_proxy);

// ─── Config Validation ───────────────────────────────────────────
const configWarnings = validateConfig();
for (const w of configWarnings) {
  logger.warn('Config warning', { message: w });
}

// ─── Middleware ──────────────────────────────────────────────

app.use(helmet());
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (mobile apps, curl, etc.)
      if (!origin) return callback(null, true);

      const allowedOrigins = config.client_origin
        .split(',')
        .map(o => o.trim())
        .filter(Boolean);

      // In development, allow localhost origins only — not a full wildcard
      if (config.node_env !== 'production') {
        try {
          const originUrl = new URL(origin);
          if (originUrl.hostname === 'localhost' || originUrl.hostname === '127.0.0.1') {
            return callback(null, true);
          }
        } catch {
          // Malformed origin — fall through
        }
        // Also check allowedOrigins for dev environments
      }

      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      callback(new Error('Not allowed by CORS'), false);
    },
    credentials: true,
  }),
);

// Webhook route — needs raw body BEFORE json parser
app.use(
  '/api/v1/webhooks',
  rateLimit({
    bucket: 'webhook',
    max_requests: config.rate_limit.webhook_per_min,
  }),
  express.raw({ type: 'application/json' }),
  webhookRoutes,
);

// Standard body parsing for all other routes
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true }));

// Request logging
app.use((req, _res, next) => {
  logger.debug(`${req.method} ${req.path}`, {
    method: req.method,
    path: req.path,
    ip: req.ip,
  });
  next();
});

// ─── Health / Liveness Check ─────────────────────────────────
// Lightweight probe for Render, uptime monitors, and load balancers.
// Bypasses auth, rate limiting, and database/Redis checks entirely so pings
// never consume Upstash/Redis quotas.
app.get(['/health', '/api/v1/health/ping'], (_req, res) => {
  res.status(200).json({ status: 'ok', uptime: process.uptime() });
});

// ─── Clerk JWT Authentication ────────────────────────────────
// Strict mode: a presented-but-invalid bearer token is rejected with 401 rather
// than silently downgraded to anonymous. A request with no token still continues
// so public/optional-auth routes work; those are gated by `requireAuth`/`optionalAuth`.
// This closes the fail-open gap where a tampered token could be treated as "no user".

app.use('/api/v1', (req, res, next) => clerkAuth(req, res, next, { authenticate: true }));

// ─── Global Rate Limit ───────────────────────────────────────
// Mounted after clerkAuth so signed-in callers are keyed by user id rather than
// by a shared NAT address. Per-route limiters use their own buckets on top of
// this, so a route's tighter budget is never spent by unrelated traffic.
// Fails open: a Redis outage should degrade throttling, not the whole API.

const globalRateLimiter = rateLimit({
  bucket: 'global',
  max_requests: config.rate_limit.global_per_min,
  fail_open: true,
});

app.use('/api/v1', (req, res, next) => {
  // Never rate-limit health checks — keep Render/uptime probes from burning Redis tokens
  if (req.path === '/health' || req.path.startsWith('/health/')) {
    return next();
  }
  return globalRateLimiter(req, res, next);
});

// ─── Routes ──────────────────────────────────────────────────

app.use('/api/v1', apiRoutes);

// Sentry connectivity check — throws so the event flows through
// setupExpressErrorHandler below. Never exposed in production.
if (config.node_env !== 'production') {
  app.get('/debug-sentry', function mainHandler() {
    throw new Error('My first Sentry error!');
  });
}

// ─── Error Handling ──────────────────────────────────────────

app.use(notFoundHandler);
// Captures errors reaching it, then forwards to our own errorHandler for the
// client-facing response. No-op when Sentry is not initialized (no SENTRY_DSN).
Sentry.setupExpressErrorHandler(app);
app.use(errorHandler);

// ─── WebSocket Server ────────────────────────────────────────

const wss = new WebSocketServer({ noServer: true });

// BUG-033 fix: track concurrent WS connections per IP to prevent DoS.
const wsConnectionsPerIp = new Map<string, number>();
const MAX_WS_PER_IP = 50; // Max concurrent WS connections per IP

// Handle WebSocket upgrade requests
server.on('upgrade', (req, socket, head) => {
  if (req.url?.startsWith('/ws/')) {
    // Rate-limit WS upgrades per IP before accepting the connection
    const ip = req.socket.remoteAddress ?? 'unknown';
    const current = wsConnectionsPerIp.get(ip) ?? 0;
    if (current >= MAX_WS_PER_IP) {
      logger.warn('WS upgrade rejected — too many connections from IP', { ip, current });
      socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      // Increment only after a successful handshake so a failed/aborted upgrade
      // never leaks a slot. Re-read the map here rather than trusting the count
      // captured above, which may be stale if another upgrade landed in between.
      wsConnectionsPerIp.set(ip, (wsConnectionsPerIp.get(ip) ?? 0) + 1);
      ws.on('close', () => {
        const count = (wsConnectionsPerIp.get(ip) ?? 1) - 1;
        if (count <= 0) {
          wsConnectionsPerIp.delete(ip);
        } else {
          wsConnectionsPerIp.set(ip, count);
        }
      });
      handleWsConnection(ws, req);
    });
  } else {
    socket.destroy();
  }
});

// Start idle room cleanup (1h interval) and master snapshot/recording sweeper (10s interval)
startIdleCleanup();
startMasterWorker();

// ─── Start ───────────────────────────────────────────────────

server.listen(config.port, () => {
  logger.info(`Kodepad server starting`, {
    port: config.port,
    environment: config.node_env,
    client_origin: config.client_origin,
  });
  logger.info(`API available at http://localhost:${config.port}/api/v1`);
});

// ─── Graceful Shutdown ───────────────────────────────────────

// Deploys send SIGTERM and follow it with SIGKILL, so the flush window is
// short and shared with whatever else is in flight.
const SHUTDOWN_DEADLINE_MS = 14_000;

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  // A restart can deliver SIGTERM twice, and a second pass would clear the
  // intervals out from under the first one's flush.
  if (shuttingDown) return;
  shuttingDown = true;

  logger.info(`Received ${signal}, shutting down gracefully...`);

  const forced = setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, SHUTDOWN_DEADLINE_MS);

  // Stop taking new work first. Editors are told to expect the server back
  // (1012 Service Restart) so their clients reconnect rather than treating this
  // as an error, and no update can land on a doc after it has been written.
  server.close(() => logger.info('HTTP server closed'));
  for (const client of wss.clients) {
    client.close(1012, 'Server restarting');
  }

  // Yjs docs are held in memory between snapshots, so this is what keeps a
  // deploy from discarding the last minute of every session. Shadow docs are
  // written on a debounce, so they get the same treatment.
  try {
    await Promise.all([flushAllRooms(), flushAllShadowDocs(), flushMessageQueue()]);
  } catch (err) {
    logger.error('Shutdown flush failed', { error: (err as Error).message });
  }

  // After the flush, never before it: the flush may be the only thing still holding
  // a pooled connection. Left undrained, these connections sit on the pooler until it
  // times them out, so the replacing process competes with this one's remains for a
  // pool that is already full.
  await closePool();

  clearTimeout(forced);
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

// BUG-041 fix: catch unhandled promise rejections so they don't crash the process.
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection', { error: reason instanceof Error ? reason.message : String(reason), stack: reason instanceof Error ? reason.stack : undefined });
});

export { app, server };
