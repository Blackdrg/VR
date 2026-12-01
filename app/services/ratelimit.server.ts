export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetMs: number;
}

const DEFAULT_LIMIT = 10;
const DEFAULT_WINDOW_MS = 60_000;
const PRUNE_AGE_MS = 120_000;
const SWEEP_INTERVAL_MS = 60_000;

const ipBuckets = new Map<string, number[]>();

function pruneStaleEntries(maxAgeMs = PRUNE_AGE_MS) {
  const cutoff = Date.now() - maxAgeMs;
  for (const [key, timestamps] of ipBuckets.entries()) {
    const recent = timestamps.filter((ts) => ts > cutoff);
    if (recent.length === 0) {
      ipBuckets.delete(key);
    } else if (recent.length !== timestamps.length) {
      ipBuckets.set(key, recent);
    }
  }
}

// Periodic sweep so long-running containers don't retain stale IP buckets
const sweepTimer = setInterval(() => {
  pruneStaleEntries();
}, SWEEP_INTERVAL_MS);
if (typeof sweepTimer.unref === "function") {
  sweepTimer.unref();
}

/**
 * Sliding-window in-memory IP rate limiter (default: 10 requests per minute).
 */
export function checkRateLimit(
  ip: string,
  limit = DEFAULT_LIMIT,
  windowMs = DEFAULT_WINDOW_MS,
): RateLimitResult {
  const now = Date.now();
  const cutoff = now - windowMs;

  const existing = ipBuckets.get(ip) ?? [];
  const recent = existing.filter((ts) => ts > cutoff);

  if (recent.length >= limit) {
    ipBuckets.set(ip, recent);
    const oldest = recent[0] ?? now;
    return {
      allowed: false,
      remaining: 0,
      resetMs: Math.max(0, oldest + windowMs - now),
    };
  }

  recent.push(now);
  ipBuckets.set(ip, recent);

  // Opportunistic cleanup to keep memory bounded
  if (ipBuckets.size > 5000) {
    for (const [key, timestamps] of ipBuckets.entries()) {
      if (timestamps.every((ts) => ts <= cutoff)) {
        ipBuckets.delete(key);
      }
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, limit - recent.length),
    resetMs: windowMs,
  };
}
