import { logWarn } from "../utils/logger.server";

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

/**
 * Distributed sliding-window counter backed by Upstash Redis REST when
 * UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN are set; otherwise falls
 * back to the in-memory rate limiter.
 */
export async function checkRateLimitAsync(
  ip: string,
  limit = DEFAULT_LIMIT,
  windowMs = DEFAULT_WINDOW_MS,
): Promise<RateLimitResult> {
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!redisUrl || !redisToken) {
    return checkRateLimit(ip, limit, windowMs);
  }

  const bucket = Math.floor(Date.now() / windowMs);
  const key = `faq:rl:${ip}:${bucket}`;
  try {
    const res = await fetch(`${redisUrl.replace(/\/$/, "")}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redisToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", key],
        ["PEXPIRE", key, String(windowMs)],
      ]),
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) {
      logWarn("ratelimit_redis_fallback", { status: res.status });
      return checkRateLimit(ip, limit, windowMs);
    }
    const json = (await res.json()) as Array<{ result?: number }>;
    const count = Number(json[0]?.result ?? 1);
    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      resetMs: windowMs - (Date.now() % windowMs),
    };
  } catch (err) {
    logWarn("ratelimit_redis_fallback", {
      message: err instanceof Error ? err.message : String(err),
    });
    return checkRateLimit(ip, limit, windowMs);
  }
}
