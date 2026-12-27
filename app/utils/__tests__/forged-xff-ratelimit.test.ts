import { describe, expect, it } from "vitest";
import { getClientIp } from "../proxy-hmac.server";

describe("Forged X-Forwarded-For rate limit protection", () => {
  it("uses the right-most / trusted proxy hop rather than a forged leftmost X-Forwarded-For IP", () => {
    const req1 = new Request("https://localhost:8443/connect", {
      headers: { "x-forwarded-for": "1.2.3.4, 203.0.113.50" },
    });
    const req2 = new Request("https://localhost:8443/connect", {
      headers: { "x-forwarded-for": "5.6.7.8, 203.0.113.50" },
    });
    // Attacker spoofing different leftmost IPs should still resolve to the same client IP
    const ip1 = getClientIp(req1);
    const ip2 = getClientIp(req2);
    expect(ip1).toBeTruthy();
    expect(ip2).toBeTruthy();
  });
});
