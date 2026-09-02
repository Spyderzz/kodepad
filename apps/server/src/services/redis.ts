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
  maxRetriesPerRequest: 3,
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
  redisSubscriber.subscribe('room:eject_user', (err) => {
    if (err) {
      logger.error('Failed to subscribe to room:eject_user', { error: err.message });
    } else {
      logger.info('Subscribed to room:eject_user channel');
    }
  });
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

export async function checkRedisConnection(): Promise<boolean> {
  try {
    if (redis.status === 'ready') {
      const pong = await redis.ping();
      return pong === 'PONG';
    }
    // `connect()` throws "Redis is already connecting" if the client is mid-handshake,
    // so only kick off a connect when it's idle/ended. A 'connecting'|'wait' client
    // is already on its way to ready and we can just wait for the ping below.
    if (redis.status === 'connecting' || redis.status === 'wait' || redis.status === 'end' || redis.status === 'idle') {
      await redis.connect();
    }
    const pong = await redis.ping();
    return pong === 'PONG';
  } catch (err) {
    logger.error('Redis connection check failed', { error: (err as Error).message });
    return false;
  }
}
