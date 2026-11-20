import Redis from 'ioredis';
import { config } from '../lib/config.js';
import { logger } from '../lib/logger.js';

export const redis = new Redis(config.redis.url, {
  maxRetriesPerRequest: 3,
  retryStrategy(times) {
    if (times > 5) return null;
    return Math.min(times * 200, 3000);
  },
  lazyConnect: false,
});

// Dedicated Redis subscriber client for pub/sub events (like user ejection)
export const redisSubscriber = new Redis(config.redis.url, {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  retryStrategy(times) {
    if (times > 5) return null;
    return Math.min(times * 200, 3000);
  },
  lazyConnect: false,
});

redis.on('error', (err) => {
  logger.error('Redis connection error', { error: err.message });
});

redis.on('connect', () => {
  logger.info('Connected to Redis');
});

redisSubscriber.on('error', (err) => {
  logger.error('Redis subscriber connection error', { error: err.message });
});

redisSubscriber.on('connect', () => {
  logger.info('Connected to Redis Subscriber');
});

redisSubscriber.subscribe('room:eject_user', (err) => {
  if (err) {
    logger.error('Failed to subscribe to room:eject_user', { error: err.message });
  } else {
    logger.info('Subscribed to room:eject_user channel');
  }
});

redisSubscriber.on('message', (channel, message) => {
  if (channel === 'room:eject_user') {
    try {
      const data = JSON.parse(message) as { roomNanoid: string; userId: string };
      if (data.roomNanoid && data.userId) {
        // Imported lazily: `ws/yjsHandler.js` imports `publishUserEjection` from
        // this module, so a static import here would create a cycle whose
        // partially-initialized exports break `validateRoomAccess` at startup.
        import('../ws/yjsHandler.js').then(({ ejectUserFromRoomLocal }) => {
          ejectUserFromRoomLocal(data.roomNanoid, data.userId);
        }).catch((err) => {
          logger.error('Failed to run local ejection from pub/sub', { error: (err as Error).message });
        });
      }
    } catch (err) {
      logger.error('Failed to parse room:eject_user message', { error: (err as Error).message });
    }
  }
});

export async function publishUserEjection(roomNanoid: string, userId: string): Promise<void> {
  try {
    await redis.publish('room:eject_user', JSON.stringify({ roomNanoid, userId }));
  } catch (err) {
    logger.error('Failed to publish user ejection', { error: (err as Error).message });
  }
}

let lastRedisCheckTime = 0;
let lastRedisCheckResult = true;
const REDIS_CHECK_CACHE_MS = 30_000;

export async function checkRedisConnection(force = false): Promise<boolean> {
  const now = Date.now();
  if (!force && now - lastRedisCheckTime < REDIS_CHECK_CACHE_MS) {
    return lastRedisCheckResult;
  }

  try {
    // Only (re)connect when the client is truly down ('close' = never connected
    // or ended). Calling connect() on a 'connecting'/'wait' client can throw
    // "Redis is already connecting" in some ioredis versions, so a mid-handshake
    // client is left alone and the ping below waits for it to become ready.
    if (redis.status === 'close') {
      await redis.connect();
    }
    const pong = await redis.ping();
    lastRedisCheckResult = pong === 'PONG';
    lastRedisCheckTime = now;
    return lastRedisCheckResult;
  } catch (err) {
    logger.error('Redis connection check failed', { error: (err as Error).message });
    lastRedisCheckResult = false;
    lastRedisCheckTime = now;
    return false;
  }
}
