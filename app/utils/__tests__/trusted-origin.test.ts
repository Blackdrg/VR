import { afterEach, describe, expect, it } from "vitest";
import { getTrustedOrigin } from "../auth-context.server";

describe("B2: getTrustedOrigin", () => {
  const originalAppUrl = process.env.SHOPIFY_APP_URL;

  afterEach(() => {
    if (originalAppUrl === undefined) {
      delete process.env.SHOPIFY_APP_URL;
    } else {
      process.env.SHOPIFY_APP_URL = originalAppUrl;
    }
  });

  it("ignores X-Forwarded-Host and uses configured SHOPIFY_APP_URL", () => {
    process.env.SHOPIFY_APP_URL = "https://app.gimik.example.com";
    const req = new Request("http://internal:8080/login", {
      headers: {
        "x-forwarded-host": "evil.attacker.com",
        "x-forwarded-proto": "https",
      },
    });

    const origin = getTrustedOrigin(req);
    expect(origin).toBe("https://app.gimik.example.com");
    expect(origin).not.toContain("evil.attacker.com");
  });

  it("falls back to request.url origin without trusting X-Forwarded-Host when SHOPIFY_APP_URL is unset", () => {
    delete process.env.SHOPIFY_APP_URL;
    const req = new Request("https://localhost:8443/login", {
      headers: {
        "x-forwarded-host": "evil.attacker.com",
        "x-forwarded-proto": "https",
      },
    });

    const origin = getTrustedOrigin(req);
    expect(origin).toBe("https://localhost:8443");
  });
});
