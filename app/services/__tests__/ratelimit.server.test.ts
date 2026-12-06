import { afterEach, describe, expect, it, vi } from "vitest";
import { checkRateLimit, checkRateLimitAsync } from "../ratelimit.server";

describe("ratelimit.server", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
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
});
