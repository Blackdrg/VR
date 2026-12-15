import { logWarn } from "../utils/logger.server";
import { isStressMockExternal } from "../utils/stress-mock.server";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetMs: number;
}

const DEFAULT_LIMIT = 10;
const DEFAULT_WINDOW_MS = 60_000;
const PRUNE_AGE_MS = 120_000;
const SWEEP_INTERVAL_MS = 60_000;
const MAX_BUCKETS = 10_000;
const REDIS_ALERT_COOLDOWN_MS = 5 * 60_000;
let lastRedisAlertAt = 0;

function notifyRedisFallback(reason: string, status?: number) {
  logWarn("ratelimit_redis_fallback", { reason, ...(status ? { status } : {}) });
  if (isStressMockExternal()) return;
  const slackUrl =
    process.env.ERROR_WEBHOOK_URL || process.env.SLACK_ALERTS_WEBHOOK_URL;
  const now = Date.now();
  if (!slackUrl || now - lastRedisAlertAt < REDIS_ALERT_COOLDOWN_MS) return;
  lastRedisAlertAt = now;
  fetch(slackUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text: `:warning: *Gimik Rate Limiter Redis Fallback* — Upstash Redis failed (${reason}${status ? ` HTTP ${status}` : ""}); instance fell back to in-memory sliding window.`,
    }),
  }).catch(() => {});
}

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

  // Bound map size to prevent memory exhaustion under spoofed-IP floods
  if (ipBuckets.size >= MAX_BUCKETS) {
    for (const [key, timestamps] of ipBuckets.entries()) {
      if (timestamps.every((ts) => ts <= cutoff)) {
        ipBuckets.delete(key);
      }
    }
    while (ipBuckets.size >= MAX_BUCKETS) {
      const oldestKey = ipBuckets.keys().next().value;
      if (oldestKey === undefined) break;
      ipBuckets.delete(oldestKey);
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
  if (isStressMockExternal()) {
    if (process.env.STRESS_DISABLE_IP_RATELIMIT === "1") {
      return { allowed: true, remaining: limit, resetMs: windowMs };
    }
    return checkRateLimit(ip, limit, windowMs);
  }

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
      notifyRedisFallback("http_error", res.status);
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
    notifyRedisFallback(err instanceof Error ? err.message : String(err));
    return checkRateLimit(ip, limit, windowMs);
  }
}

const dailyLlmBuckets = new Map<string, number>();

/**
 * Per-tenant daily Gemini LLM circuit breaker backed by Upstash Redis REST
 * (with bounded in-memory fallback) to stop bot floods or runaway loops
 * before the daily margin watchdog cron runs.
 */
export async function checkDailyTenantLlmCircuitBreaker(
  tenantId: string,
  dailyLimit = Number(process.env.DAILY_TENANT_LLM_CAP || 1000),
): Promise<{ allowed: boolean; count: number; limit: number }> {
  if (isStressMockExternal() || !tenantId || dailyLimit <= 0) {
    return { allowed: true, count: 0, limit: dailyLimit };
  }

  const dayKey = new Date().toISOString().slice(0, 10);
  const memKey = `${tenantId}:${dayKey}`;

  const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (redisUrl && redisToken) {
    const key = `gimik:cb:${tenantId}:${dayKey}`;
    try {
      const res = await fetch(`${redisUrl.replace(/\/$/, "")}/pipeline`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${redisToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([
          ["INCR", key],
          ["EXPIRE", key, "90000"],
        ]),
        signal: AbortSignal.timeout(1500),
      });
      if (res.ok) {
        const json = (await res.json()) as Array<{ result?: number }>;
        const count = Number(json[0]?.result ?? 1);
        const allowed = count <= dailyLimit;
        if (!allowed) {
          logWarn("tenant_llm_circuit_breaker_tripped", {
            tenantId,
            count,
            dailyLimit,
          });
        }
        return { allowed, count, limit: dailyLimit };
      }
    } catch {
      // Fall back to in-memory counter on Redis failure
    }
  }

  if (dailyLlmBuckets.size >= MAX_BUCKETS) {
    const oldest = dailyLlmBuckets.keys().next().value;
    if (oldest !== undefined) dailyLlmBuckets.delete(oldest);
  }
  const nextCount = (dailyLlmBuckets.get(memKey) ?? 0) + 1;
  dailyLlmBuckets.set(memKey, nextCount);
  const allowed = nextCount <= dailyLimit;
  if (!allowed) {
    logWarn("tenant_llm_circuit_breaker_tripped", {
      tenantId,
      count: nextCount,
      dailyLimit,
    });
  }
  return { allowed, count: nextCount, limit: dailyLimit };
}

/**
 * Global daily Gemini LLM circuit breaker for the public /audit endpoint
 * so unauthenticated traffic cannot drain Gemini spend.
 */
export async function checkGlobalAuditLlmCap(
  dailyLimit = Number(process.env.DAILY_AUDIT_LLM_CAP || 200),
): Promise<{ allowed: boolean; count: number; limit: number }> {
  return checkDailyTenantLlmCircuitBreaker("__global_audit__", dailyLimit);
}
