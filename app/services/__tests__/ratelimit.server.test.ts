import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkDailyTenantLlmCircuitBreaker,
  checkRateLimit,
  checkRateLimitAsync,
} from "../ratelimit.server";

describe("ratelimit.server", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.ERROR_WEBHOOK_URL;
    delete process.env.SLACK_ALERTS_WEBHOOK_URL;
    delete process.env.STRESS_MOCK_EXTERNAL;
    delete process.env.K_SERVICE;
  });
  it("allows requests up to the limit and blocks excess requests", () => {
    const ip = `test-ip-${Date.now()}-1`;
    const first = checkRateLimit(ip, 2, 60_000);
    const second = checkRateLimit(ip, 2, 60_000);
    const third = checkRateLimit(ip, 2, 60_000);

    expect(first.allowed).toBe(true);
    expect(first.remaining).toBe(1);
    expect(second.allowed).toBe(true);
    expect(second.remaining).toBe(0);
    expect(third.allowed).toBe(false);
    expect(third.remaining).toBe(0);
  });

  it("isolates rate limit buckets per IP", () => {
    const ipA = `test-ip-${Date.now()}-a`;
    const ipB = `test-ip-${Date.now()}-b`;

    checkRateLimit(ipA, 1, 60_000);
    const blockedA = checkRateLimit(ipA, 1, 60_000);
    const allowedB = checkRateLimit(ipB, 1, 60_000);

    expect(blockedA.allowed).toBe(false);
    expect(allowedB.allowed).toBe(true);
  });

  it("logs a warning and falls back to in-memory limiter when Upstash Redis is unreachable", async () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://redis.invalid";
    process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("connect ECONNREFUSED"));

    const ip = `test-ip-${Date.now()}-fallback`;
    const result = await checkRateLimitAsync(ip, 5, 60_000);

    expect(result.allowed).toBe(true);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0]?.[0]).toContain("ratelimit_redis_fallback");
  });

  it("sends Redis fallback alert to ERROR_WEBHOOK_URL when configured", async () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://redis.invalid";
    process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";
    process.env.ERROR_WEBHOOK_URL = "https://hooks.slack.com/services/error-webhook";

    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        if (String(input).startsWith("https://redis.invalid")) {
          throw new Error("Redis timeout");
        }
        return new Response("ok", { status: 200 });
      });

    const ip = `test-ip-${Date.now()}-alert`;
    const result = await checkRateLimitAsync(ip, 5, 60_000);

    expect(result.allowed).toBe(true);
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://hooks.slack.com/services/error-webhook",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("forbids STRESS_MOCK_EXTERNAL=1 when K_SERVICE is set", async () => {
    process.env.STRESS_MOCK_EXTERNAL = "1";
    process.env.K_SERVICE = "gimik-api";
    await expect(checkRateLimitAsync("127.0.0.1", 10, 60_000)).rejects.toThrow(
      /STRESS_MOCK_EXTERNAL=1 is strictly forbidden/,
    );
  });

  it("trips per-tenant daily LLM circuit breaker once daily cap is exceeded", async () => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const tid = `t_cb_${Date.now()}`;
    const r1 = await checkDailyTenantLlmCircuitBreaker(tid, 2);
    const r2 = await checkDailyTenantLlmCircuitBreaker(tid, 2);
    const r3 = await checkDailyTenantLlmCircuitBreaker(tid, 2);

    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.count).toBe(3);
  });
});
