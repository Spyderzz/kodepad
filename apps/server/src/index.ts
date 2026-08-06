import http from 'node:http';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { config, validateConfig } from './lib/config.js';
import { logger } from './lib/logger.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { clerkAuth } from './middleware/auth.js';
import apiRoutes from './routes/index.js';
import webhookRoutes from './routes/webhooks.js';

const app = express();
const server = http.createServer(app);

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

      // In development, be permissive
      if (config.node_env !== 'production') {
        return callback(null, true);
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
app.use('/api/v1/webhooks', express.raw({ type: 'application/json' }), webhookRoutes);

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

// ─── Clerk JWT Authentication ────────────────────────────────

app.use('/api/v1', clerkAuth);

// ─── Routes ──────────────────────────────────────────────────

app.use('/api/v1', apiRoutes);

// ─── Error Handling ──────────────────────────────────────────

app.use(notFoundHandler);
app.use(errorHandler);

// ─── WebSocket Server ────────────────────────────────────────

import { WebSocketServer } from 'ws';
import { handleWsConnection } from './ws/index.js';
import { startIdleCleanup } from './ws/yjsHandler.js';

const wss = new WebSocketServer({ noServer: true });

// Handle WebSocket upgrade requests
server.on('upgrade', (req, socket, head) => {
  if (req.url?.startsWith('/ws/')) {
    wss.handleUpgrade(req, socket, head, (ws) => {
      handleWsConnection(ws, req);
    });
  } else {
    socket.destroy();
  }
});

// Start idle room cleanup (1h interval)
startIdleCleanup();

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

function shutdown(signal: string) {
  logger.info(`Received ${signal}, shutting down gracefully...`);
  server.close(() => {
    logger.info('HTTP server closed');
    process.exit(0);
  });

  // Force close after 10s
  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10_000);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

export { app, server };
