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
        const cutoff = now - windowMs;
        const member = `${now}-${Math.random().toString(36).slice(2, 10)}`;

        await redisCmd.zremrangebyscore(key, 0, cutoff);
        const count = await redisCmd.zcard(key);

        if (count >= maxRequests) {
          const oldestEntries = await redisCmd.zrange(key, 0, 0, 'WITHSCORES');
          const oldestScore = oldestEntries.length >= 2 ? Number(oldestEntries[1]) : now;
          const retryAfterMs = Math.max(1000, oldestScore + windowMs - now);
          const retryAfterSeconds = Math.ceil(retryAfterMs / 1000);
          res.setHeader('Retry-After', String(retryAfterSeconds));
          res.status(429).json({ error: errorMessage });
          return;
        }

        await redisCmd.zadd(key, now, member);
        await redisCmd.pexpire(key, windowMs);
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
