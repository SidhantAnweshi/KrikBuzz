import { describe, expect, it } from 'vitest';
import { checkInMemorySlidingWindow } from './rateLimit.js';

describe('checkInMemorySlidingWindow', () => {
  it('allows 5 requests in 10s, blocks the 6th, and allows again after the window elapses', () => {
    const store = new Map<string, number[]>();
    const key = 'user1:demo';
    const start = 1_000_000;

    for (let i = 0; i < 5; i++) {
      const res = checkInMemorySlidingWindow(store, key, start + i * 500, 10_000, 5);
      expect(res.allowed).toBe(true);
    }

    const sixth = checkInMemorySlidingWindow(store, key, start + 3000, 10_000, 5);
    expect(sixth.allowed).toBe(false);
    expect(sixth.retryAfterSeconds).toBeGreaterThan(0);

    // After the first request expires (>10s after `start`), a new request is allowed
    const afterWindow = checkInMemorySlidingWindow(store, key, start + 10_001, 10_000, 5);
    expect(afterWindow.allowed).toBe(true);
  });
});
