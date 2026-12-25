import pg from 'pg';
import { Redis } from 'ioredis';
import { config } from '../config.js';

const { Pool } = pg;

export const pool = new Pool({
  connectionString: config.databaseUrl,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

pool.on('error', (err) => {
  console.error('[db] Unexpected idle PostgreSQL client error:', err.message);
});

function createRedisClient(role: 'cmd' | 'sub'): Redis | null {
  if (!config.redisUrl) {
    return null;
  }

  const client = new Redis(config.redisUrl, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    retryStrategy(times) {
      return Math.min(times * 200, 3000);
    },
  });

  client.on('error', (err) => {
    console.error(`[redis:${role}] Error:`, err.message);
  });

  return client;
}

export const redisCmd = createRedisClient('cmd');
export const redisSub = createRedisClient('sub');
