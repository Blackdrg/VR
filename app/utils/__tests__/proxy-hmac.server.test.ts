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
  const ts = 1700000000;
  const nowMs = ts * 1000;

  it("accepts a valid Shopify App Proxy signature within timestamp window", () => {
    const url = signParams(
      { shop: "demo-store.myshopify.com", timestamp: String(ts) },
      secret,
    );
    expect(verifyAppProxyHmac(url, secret, nowMs)).toBe(true);
  });

  it("rejects replayed requests with expired or missing timestamps", () => {
    const url = signParams(
      { shop: "demo-store.myshopify.com", timestamp: String(ts) },
      secret,
    );
    expect(verifyAppProxyHmac(url, secret, (ts + 301) * 1000)).toBe(false);

    const noTs = signParams({ shop: "demo-store.myshopify.com" }, secret);
    expect(verifyAppProxyHmac(noTs, secret, nowMs)).toBe(false);
  });

  it("handles repeated query keys per Shopify App Proxy spec", () => {
    const pairs = ["extra=a,b", "shop=demo.myshopify.com", `timestamp=${ts}`]
      .sort()
      .join("");
    const sig = crypto.createHmac("sha256", secret).update(pairs).digest("hex");
    const url = new URL(
      `https://example.com/proxy/ask?shop=demo.myshopify.com&extra=a&extra=b&timestamp=${ts}&signature=${sig}`,
    );
    expect(verifyAppProxyHmac(url, secret, nowMs)).toBe(true);
  });

  it("rejects a tampered parameter", () => {
    const url = signParams(
      { shop: "demo-store.myshopify.com", timestamp: String(ts) },
      secret,
    );
    url.searchParams.set("shop", "evil-store.myshopify.com");
    expect(verifyAppProxyHmac(url, secret, nowMs)).toBe(false);
  });

  it("rejects missing or non-hex signatures and missing secrets", () => {
    const url = new URL(
      `https://example.com/proxy/ask?shop=test.myshopify.com&timestamp=${ts}`,
    );
    expect(verifyAppProxyHmac(url, secret, nowMs)).toBe(false);
    url.searchParams.set("signature", "not-hex!");
    expect(verifyAppProxyHmac(url, secret, nowMs)).toBe(false);
    expect(verifyAppProxyHmac(url, "", nowMs)).toBe(false);
  });
});

describe("getClientIp", () => {
  it("extracts the rightmost trusted LB IP from x-forwarded-for", () => {
    const req = new Request("https://example.com", {
      headers: { "x-forwarded-for": "203.0.113.10, 10.0.0.1" },
    });
    expect(getClientIp(req)).toBe("10.0.0.1");
  });

  it("ignores spoofed cf-connecting-ip unless CLOUDFLARE_PROXIED=true, and falls back to x-real-ip or unknown", () => {
    const cfReq = new Request("https://example.com", {
      headers: { "cf-connecting-ip": "198.51.100.5" },
    });
    expect(getClientIp(cfReq)).toBe("unknown");

    const prev = process.env.CLOUDFLARE_PROXIED;
    const prevSecret = process.env.CLOUDFLARE_ORIGIN_SECRET;
    process.env.CLOUDFLARE_PROXIED = "true";
    process.env.CLOUDFLARE_ORIGIN_SECRET = "cf_secret_123";
    try {
      expect(getClientIp(cfReq)).toBe("unknown");
      const cfReqWithSecret = new Request("https://example.com", {
        headers: {
          "cf-connecting-ip": "198.51.100.5",
          "x-cloudflare-origin-secret": "cf_secret_123",
        },
      });
      expect(getClientIp(cfReqWithSecret)).toBe("198.51.100.5");
    } finally {
      if (prev === undefined) delete process.env.CLOUDFLARE_PROXIED;
      else process.env.CLOUDFLARE_PROXIED = prev;
      if (prevSecret === undefined) delete process.env.CLOUDFLARE_ORIGIN_SECRET;
      else process.env.CLOUDFLARE_ORIGIN_SECRET = prevSecret;
    }

    const realIpReq = new Request("https://example.com", {
      headers: { "x-real-ip": "192.0.2.44" },
    });
    expect(getClientIp(realIpReq)).toBe("192.0.2.44");
    expect(getClientIp(new Request("https://example.com"))).toBe("unknown");
  });
});
