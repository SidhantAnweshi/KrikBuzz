import type { NextFunction, Request, Response } from 'express';
import { redisCmd } from '../db/index.js';

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

export function checkInMemorySlidingWindow(
  store: Map<string, number[]>,
  key: string,
  now: number,
  windowMs: number,
  maxRequests: number
): RateLimitDecision {
  const cutoff = now - windowMs;
  const timestamps = (store.get(key) ?? []).filter((ts) => ts > cutoff);

  if (timestamps.length >= maxRequests) {
    const oldest = timestamps[0] ?? now;
    const retryAfterMs = Math.max(1000, oldest + windowMs - now);
    store.set(key, timestamps);
    return { allowed: false, retryAfterSeconds: Math.ceil(retryAfterMs / 1000) };
  }

  timestamps.push(now);
  store.set(key, timestamps);
  return { allowed: true, retryAfterSeconds: 0 };
}

export interface SlidingWindowOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  keyGenerator?: (req: Request) => string;
  errorMessage?: string;
}

const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])
local maxRequests = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, 0, now - windowMs)
local count = redis.call('ZCARD', key)
if count >= maxRequests then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local oldestScore = now
  if #oldest >= 2 then
    oldestScore = tonumber(oldest[2])
  end
  return {0, oldestScore}
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, windowMs)
return {1, 0}
`;

export function createSlidingWindowRateLimiter(options: SlidingWindowOptions) {
  const memoryStore = new Map<string, number[]>();
  const { windowMs, maxRequests, keyPrefix } = options;
  const errorMessage =
    options.errorMessage ?? 'Rate limit exceeded. Max 5 messages per 10 seconds.';

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const id = options.keyGenerator
      ? options.keyGenerator(req)
      : `${req.user?.id ?? req.ip ?? 'anon'}:${String(req.params.id ?? 'global')}`;
    const key = `${keyPrefix}:${id}`;
    const now = Date.now();

    if (redisCmd && redisCmd.status === 'ready') {
      try {
        const member = `${now}-${Math.random().toString(36).slice(2, 10)}`;
        const result = (await redisCmd.eval(
          SLIDING_WINDOW_LUA,
          1,
          key,
          String(now),
          String(windowMs),
          String(maxRequests),
          member
        )) as [number, number];

        const allowed = Number(result[0]) === 1;
        if (!allowed) {
          const oldestScore = Number(result[1]) || now;
          const retryAfterMs = Math.max(1000, oldestScore + windowMs - now);
          const retryAfterSeconds = Math.ceil(retryAfterMs / 1000);
          res.setHeader('Retry-After', String(retryAfterSeconds));
          res.status(429).json({ error: errorMessage });
          return;
        }

        next();
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[rateLimit] Redis failed, using in-memory fallback: ${msg}`);
      }
    }

    const decision = checkInMemorySlidingWindow(memoryStore, key, now, windowMs, maxRequests);
    if (!decision.allowed) {
      res.setHeader('Retry-After', String(decision.retryAfterSeconds));
      res.status(429).json({ error: errorMessage });
      return;
    }

    next();
  };
}
