import Redis from 'ioredis';
import { config } from '../lib/config.js';
import { logger } from '../lib/logger.js';

export const redis = new Redis(config.redis.url, {
  maxRetriesPerRequest: 3,
  retryStrategy(times) {
    if (times > 5) return null;
    return Math.min(times * 200, 3000);
  },
  lazyConnect: true,
});

redis.on('error', (err) => {
  logger.error('Redis connection error', { error: err.message });
});

redis.on('connect', () => {
  logger.info('Connected to Redis');
});

export async function checkRedisConnection(): Promise<boolean> {
  try {
    await redis.connect();
    const pong = await redis.ping();
    return pong === 'PONG';
  } catch (err) {
    logger.error('Redis connection check failed', { error: (err as Error).message });
    return false;
  }
}
