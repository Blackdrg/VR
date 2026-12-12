import { afterEach, describe, expect, it, vi } from "vitest";

const tenantFindUniqueMock = vi.hoisted(() => vi.fn());

vi.mock("../../db.server", () => ({
  default: {
    tenant: {
      findUnique: tenantFindUniqueMock,
    },
  },
}));

import { issueWidgetSession } from "../../services/widget-auth.server";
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

  describe("unified WIDGET_JWT_SECRET", () => {
    const origJwt = process.env.WIDGET_JWT_SECRET;
    const origTok = process.env.WIDGET_TOKEN_SECRET;
    const origEnc = process.env.CREDENTIALS_ENCRYPTION_KEY;
    const origShopify = process.env.SHOPIFY_API_SECRET;

    afterEach(() => {
      if (origJwt === undefined) delete process.env.WIDGET_JWT_SECRET;
      else process.env.WIDGET_JWT_SECRET = origJwt;
      if (origTok === undefined) delete process.env.WIDGET_TOKEN_SECRET;
      else process.env.WIDGET_TOKEN_SECRET = origTok;
      if (origEnc === undefined) delete process.env.CREDENTIALS_ENCRYPTION_KEY;
      else process.env.CREDENTIALS_ENCRYPTION_KEY = origEnc;
      if (origShopify === undefined) delete process.env.SHOPIFY_API_SECRET;
      else process.env.SHOPIFY_API_SECRET = origShopify;
    });

    it("verifies tokens signed by widget-auth.server.ts in sdk-auth.server.ts when only WIDGET_JWT_SECRET is set", async () => {
      process.env.WIDGET_JWT_SECRET = "unified_jwt_secret_123";
      delete process.env.WIDGET_TOKEN_SECRET;
      delete process.env.CREDENTIALS_ENCRYPTION_KEY;
      delete process.env.SHOPIFY_API_SECRET;

      tenantFindUniqueMock.mockResolvedValue({
        id: "t_unified",
        allowedOrigins: JSON.stringify(["https://store.example.com"]),
      });

      const req = new Request("https://api.example.com/api/v1/widget/init", {
        method: "POST",
        headers: {
          Origin: "https://store.example.com",
          "X-Gimik-Key": "pk_live_unified_test",
        },
      });
      const { token } = await issueWidgetSession(req);
      expect(typeof token).toBe("string");

      expect(
        verifyWidgetToken(token, {
          tenantId: "t_unified",
          origin: "https://store.example.com",
        }),
      ).toBe(true);
    });
  });
});
