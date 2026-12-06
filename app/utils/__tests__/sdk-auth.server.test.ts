import { describe, expect, it, vi } from "vitest";

vi.mock("../../db.server", () => ({ default: {} }));

import {
  generatePublishableKey,
  hashIpForToken,
  signWidgetToken,
  verifySdkOrigin,
  verifyWidgetToken,
} from "../sdk-auth.server";

describe("sdk-auth.server", () => {
  it("generates pk_live_ prefixed publishable keys", () => {
    const key = generatePublishableKey();
    expect(key.startsWith("pk_live_")).toBe(true);
    expect(key.length).toBeGreaterThan(20);
  });

  it("validates Origin against allowedOrigins allowlist", () => {
    const allowed = JSON.stringify(["https://shop.example.com"]);
    expect(verifySdkOrigin("https://shop.example.com", allowed)).toBe(true);
    expect(verifySdkOrigin("https://evil.example.com", allowed)).toBe(false);
    expect(verifySdkOrigin(null, allowed)).toBe(false);
    expect(verifySdkOrigin("https://any.example.com", null)).toBe(true);
  });

  it("mints and verifies short-lived widget JWT scoped to tenant, origin, and ipHash", () => {
    const ipHash = hashIpForToken("1.2.3.4");
    const token = signWidgetToken({
      tenantId: "t1",
      origin: "https://shop.example.com",
      ipHash,
    });
    expect(
      verifyWidgetToken(token, {
        tenantId: "t1",
        origin: "https://shop.example.com",
        ipHash,
      }),
    ).toBe(true);
    expect(
      verifyWidgetToken(token, {
        tenantId: "t2",
        origin: "https://shop.example.com",
        ipHash,
      }),
    ).toBe(false);
    expect(
      verifyWidgetToken(token, {
        tenantId: "t1",
        origin: "https://evil.example.com",
        ipHash,
      }),
    ).toBe(false);
  });
});
