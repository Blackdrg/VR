import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { getClientIp, verifyAppProxyHmac } from "../proxy-hmac.server";

function signParams(params: Record<string, string>, secret: string): URL {
  const pairs = Object.entries(params)
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join("");
  const signature = crypto
    .createHmac("sha256", secret)
    .update(pairs)
    .digest("hex");
  const url = new URL("https://example.com/proxy/ask");
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  url.searchParams.set("signature", signature);
  return url;
}

describe("verifyAppProxyHmac", () => {
  const secret = "test_shopify_secret";

  it("accepts a valid Shopify App Proxy signature", () => {
    const url = signParams(
      { shop: "demo-store.myshopify.com", timestamp: "1700000000" },
      secret,
    );
    expect(verifyAppProxyHmac(url, secret)).toBe(true);
  });

  it("rejects a tampered parameter", () => {
    const url = signParams(
      { shop: "demo-store.myshopify.com", timestamp: "1700000000" },
      secret,
    );
    url.searchParams.set("shop", "evil-store.myshopify.com");
    expect(verifyAppProxyHmac(url, secret)).toBe(false);
  });

  it("rejects missing or non-hex signatures and missing secrets", () => {
    const url = new URL("https://example.com/proxy/ask?shop=test.myshopify.com");
    expect(verifyAppProxyHmac(url, secret)).toBe(false);
    url.searchParams.set("signature", "not-hex!");
    expect(verifyAppProxyHmac(url, secret)).toBe(false);
    expect(verifyAppProxyHmac(url, "")).toBe(false);
  });
});

describe("getClientIp", () => {
  it("extracts the first IP from x-forwarded-for", () => {
    const req = new Request("https://example.com", {
      headers: { "x-forwarded-for": "203.0.113.10, 10.0.0.1" },
    });
    expect(getClientIp(req)).toBe("203.0.113.10");
  });

  it("falls back to cf-connecting-ip, x-real-ip, or unknown", () => {
    const cfReq = new Request("https://example.com", {
      headers: { "cf-connecting-ip": "198.51.100.5" },
    });
    expect(getClientIp(cfReq)).toBe("198.51.100.5");
    expect(getClientIp(new Request("https://example.com"))).toBe("unknown");
  });
});
