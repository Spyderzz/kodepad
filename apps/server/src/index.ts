import http from 'node:http';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { config } from './lib/config.js';
import { logger } from './lib/logger.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import apiRoutes from './routes/index.js';

const app = express();
const server = http.createServer(app);

// ─── Middleware ──────────────────────────────────────────────

app.use(helmet());
app.use(
  cors({
    origin: config.client_origin,
    credentials: true,
  }),
);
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

// ─── Clerk JWT Authentication Middleware ─────────────────────

app.use('/api/v1', (req, _res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    // No token — continue as anonymous
    next();
    return;
  }

  // TODO: Verify Clerk JWT and attach req.user
  // const token = authHeader.slice(7);
  // const payload = await verifyToken(token);
  // if (payload) { req.user = { sub: payload.sub, email: payload.email }; }
  next();
});

// ─── Routes ──────────────────────────────────────────────────

app.use('/api/v1', apiRoutes);

// ─── Error Handling ──────────────────────────────────────────

app.use(notFoundHandler);
app.use(errorHandler);

// ─── WebSocket Server ────────────────────────────────────────

// TODO: Initialize ws.Server for Yjs relay + chat
// const wss = new WebSocketServer({ server, path: '/ws' });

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
