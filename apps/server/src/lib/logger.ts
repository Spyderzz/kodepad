import path from 'node:path';
import { fileURLToPath } from 'node:url';
import winston from 'winston';
import { config } from './config.js';

// Log files resolve against the server package root, not the process CWD —
// under PM2 the CWD is not guaranteed to be the app directory.
// This file sits two levels below the package root in both src/ and dist/.
const LOG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../logs');

export const logger = winston.createLogger({
  level: config.node_env === 'production' ? 'info' : 'debug',
  format: winston.format.combine(
    // No format string: winston forwards it to fecha as a token pattern, so
    // 'ISO' renders literally as I + tenths-of-a-second + O. The default is ISO-8601.
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    config.node_env === 'production'
      ? winston.format.json()
      : winston.format.prettyPrint({ colorize: true }),
  ),
  defaultMeta: { service: 'kodepad-server' },
  transports: [
    new winston.transports.Console({
      stderrLevels: ['error'],
    }),
  ],
});

// Production file logging
if (config.node_env === 'production') {
  logger.add(
    new winston.transports.File({
      filename: path.join(LOG_DIR, 'error.log'),
      level: 'error',
      maxsize: 10 * 1024 * 1024, // 10 MB
      maxFiles: 5,
    }),
  );
  logger.add(
    new winston.transports.File({
      filename: path.join(LOG_DIR, 'combined.log'),
      maxsize: 10 * 1024 * 1024,
      maxFiles: 5,
    }),
  );
}
