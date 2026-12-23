import crypto from "node:crypto";

const DEFAULT_MAX_AGE_SECONDS = 300;

/**
 * Verifies Shopify App Proxy HMAC-SHA256 signature and timestamp freshness on
 * incoming proxy requests.
 * Shopify signs query params by grouping repeated keys with commas, sorting
 * key=value pairs (excluding `signature`), concatenating without a delimiter,
 * and computing HMAC-SHA256 with SHOPIFY_API_SECRET.
 */
export function verifyAppProxyHmac(
  url: URL,
  apiSecret = process.env.SHOPIFY_API_SECRET || "",
  nowMs = Date.now(),
  maxAgeSeconds = DEFAULT_MAX_AGE_SECONDS,
): boolean {
  if (!apiSecret) return false;

  const signature = url.searchParams.get("signature");
  if (!signature || !/^[0-9a-f]+$/i.test(signature)) {
    return false;
  }

  const timestamp = url.searchParams.get("timestamp");
  if (!timestamp || !/^\d+$/.test(timestamp)) {
    return false;
  }
  const nowSec = Math.floor(nowMs / 1000);
  const tsSec = Number(timestamp);
  if (!Number.isFinite(tsSec) || Math.abs(nowSec - tsSec) > maxAgeSeconds) {
    return false;
  }

  const grouped = new Map<string, string[]>();
  for (const [key, value] of url.searchParams.entries()) {
    if (key === "signature") continue;
    const existing = grouped.get(key);
    if (existing) {
      existing.push(value);
    } else {
      grouped.set(key, [value]);
    }
  }

  const pairs = Array.from(grouped.entries())
    .map(([key, values]) => `${key}=${values.join(",")}`)
    .sort();

  const expectedHex = crypto
    .createHmac("sha256", apiSecret)
    .update(pairs.join(""))
    .digest("hex");

  const sigBuf = Buffer.from(signature.toLowerCase(), "utf8");
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), "utf8");

  if (sigBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(sigBuf, expectedBuf);
}

/**
 * Extracts client IP from standard proxy headers for rate limiting.
 * Prefers edge-verified headers (cf-connecting-ip, x-real-ip) when present,
 * and bounds length to prevent oversized header keys in rate-limit buckets.
 */
export function getClientIp(request: Request): string {
  const cfOriginSecret = process.env.CLOUDFLARE_ORIGIN_SECRET;
  const presentedSecret = request.headers.get("x-cloudflare-origin-secret");
  if (
    process.env.CLOUDFLARE_PROXIED === "true" &&
    cfOriginSecret &&
    presentedSecret &&
    cfOriginSecret.length === presentedSecret.length &&
    crypto.timingSafeEqual(
      Buffer.from(cfOriginSecret, "utf8"),
      Buffer.from(presentedSecret, "utf8"),
    )
  ) {
    const cfIp = request.headers.get("cf-connecting-ip")?.trim();
    if (cfIp) return cfIp.slice(0, 64);
  }

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      // Rightmost entry is appended by the trusted load balancer (e.g. Cloud Run)
      return parts[parts.length - 1].slice(0, 64) || "unknown";
    }
  }

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);

  return "unknown";
}
