import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import prisma from "../db.server";
import { getClientIp } from "../utils/proxy-hmac.server";
import { verifySdkOrigin } from "../utils/sdk-auth.server";

const WIDGET_TTL_SECONDS = 30 * 60;

function getWidgetJwtSecret(): string {
  return (
    process.env.WIDGET_JWT_SECRET ||
    process.env.WIDGET_TOKEN_SECRET ||
    process.env.CREDENTIALS_ENCRYPTION_KEY ||
    process.env.SHOPIFY_API_SECRET ||
    "dev-widget-jwt-secret"
  );
}

function hashIp(ip: string): string {
  const salt = process.env.IP_HASH_SALT || "gimik-ip-salt";
  return createHash("sha256")
    .update(`${salt}:${ip}`)
    .digest("hex")
    .slice(0, 16);
}

export function corsHeaders(allowedOrigin: string): HeadersInit {
  return {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization, X-Gimik-Key, x-gimik-widget-token",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
    Vary: "Origin",
  };
}

function signHs256Jwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(
    JSON.stringify({ alg: "HS256", typ: "JWT" }),
  ).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(
    JSON.stringify({ ...payload, iat: now, exp: now + WIDGET_TTL_SECONDS }),
  ).toString("base64url");
  const sig = createHmac("sha256", getWidgetJwtSecret())
    .update(`${header}.${body}`, "utf8")
    .digest("base64url");
  return `${header}.${body}.${sig}`;
}

function verifyHs256Jwt(
  token: string,
): { tid?: string; org?: string; iph?: string; exp?: number } | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = createHmac("sha256", getWidgetJwtSecret())
    .update(`${header}.${body}`, "utf8")
    .digest("base64url");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(body, "base64url").toString("utf8"),
    ) as { tid?: string; org?: string; iph?: string; exp?: number };
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Verifies Cloudflare Turnstile (when TURNSTILE_SECRET_KEY is configured)
 * and mints a 30-minute origin + IP-bound Widget JWT.
 */
export async function issueWidgetSession(request: Request) {
  const origin = request.headers.get("Origin");
  const publicKey = request.headers.get("X-Gimik-Key")?.trim();
  if (!origin || !publicKey) {
    throw new Response("Missing origin or key", { status: 403 });
  }

  const tenant = await prisma.tenant.findUnique({
    where: { publishableKey: publicKey },
    select: { id: true, allowedOrigins: true },
  });

  if (!tenant || !verifySdkOrigin(origin, tenant.allowedOrigins)) {
    throw new Response("Origin not allowed", { status: 403 });
  }

  const clientIp = getClientIp(request);
  const turnstileSecret = process.env.TURNSTILE_SECRET_KEY;
  if (turnstileSecret) {
    let turnstileToken = "";
    try {
      const body = (await request.json()) as { turnstileToken?: string };
      turnstileToken = body.turnstileToken ?? "";
    } catch {
      turnstileToken = "";
    }

    const verifyRes = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          secret: turnstileSecret,
          response: turnstileToken,
          remoteip: clientIp,
        }),
      },
    );
    const outcome = (await verifyRes.json()) as { success: boolean };
    if (!outcome.success) {
      throw new Response("Bot verification failed", {
        status: 403,
        headers: corsHeaders(origin),
      });
    }
  }

  const jwt = signHs256Jwt({
    tid: tenant.id,
    org: origin.trim().toLowerCase().replace(/\/$/, ""),
    iph: hashIp(clientIp),
  });

  return { token: jwt, headers: corsHeaders(origin) };
}

export async function verifyWidgetRequest(request: Request) {
  const origin = request.headers.get("Origin");
  const authHeader = request.headers.get("Authorization");
  if (!origin || !authHeader?.startsWith("Bearer ")) {
    throw new Response("Unauthorized", { status: 401 });
  }

  const payload = verifyHs256Jwt(authHeader.slice(7));
  if (!payload?.tid) {
    throw new Response("Unauthorized", { status: 401 });
  }

  const currentIpHash = hashIp(getClientIp(request));
  const normalizedOrigin = origin.trim().toLowerCase().replace(/\/$/, "");
  if (payload.org !== normalizedOrigin || payload.iph !== currentIpHash) {
    throw new Response("Session context mismatch", { status: 403 });
  }

  return {
    tenantId: String(payload.tid),
    origin,
    headers: corsHeaders(origin),
  };
}
