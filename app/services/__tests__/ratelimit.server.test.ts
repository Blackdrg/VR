import { describe, expect, it } from "vitest";
import { checkRateLimit } from "../ratelimit.server";

describe("ratelimit.server", () => {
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
});
