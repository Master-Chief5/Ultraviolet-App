/**
 * Light per-IP fixed-window rate limit, kept in the function instance's memory. With Fluid compute an
 * instance serves many requests, so this blunts bursts from one client; it is not a global guarantee
 * (instances do not share memory). The subscription cap and same-origin check are the real limits.
 */
export interface RateLimiter {
  /** Returns seconds to wait when over the limit, otherwise 0 (and counts the hit). */
  hit(key: string): number;
}

export function memoryRateLimiter(limit: number, windowMs: number, now: () => number = Date.now): RateLimiter {
  const buckets = new Map<string, { start: number; count: number }>();
  return {
    hit(key) {
      const t = now();
      if (buckets.size > 5000) {
        for (const [k, b] of buckets) if (t - b.start >= windowMs) buckets.delete(k);
        if (buckets.size > 5000) buckets.clear();
      }
      const b = buckets.get(key);
      if (!b || t - b.start >= windowMs) {
        buckets.set(key, { start: t, count: 1 });
        return 0;
      }
      if (b.count >= limit) return Math.max(1, Math.ceil((b.start + windowMs - t) / 1000));
      b.count++;
      return 0;
    },
  };
}
