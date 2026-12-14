import crypto from "node:crypto";
import prisma from "../db.server";
import { getClientIp } from "./proxy-hmac.server";

const WIDGET_TOKEN_TTL_SECONDS = 30 * 60;

export function getWidgetJwtSecret(): string {
  const secret =
    process.env.WIDGET_JWT_SECRET ||
    process.env.WIDGET_TOKEN_SECRET ||
    process.env.CREDENTIALS_ENCRYPTION_KEY ||
    process.env.SHOPIFY_API_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "WIDGET_JWT_SECRET (or CREDENTIALS_ENCRYPTION_KEY / SHOPIFY_API_SECRET) must be set in production.",
    );
  }
  return "dev-widget-token-secret";
}

export function hashIpForToken(ip: string): string {
  return crypto
    .createHash("sha256")
    .update(ip || "unknown", "utf8")
    .digest("hex")
    .slice(0, 16);
}

export function signWidgetToken(payload: {
  tenantId: string;
  origin: string;
  ipHash: string;
}): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(
    JSON.stringify({
      ...payload,
      exp: Math.floor(Date.now() / 1000) + WIDGET_TOKEN_TTL_SECONDS,
    }),
  ).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getWidgetJwtSecret())
    .update(`${header}.${body}`, "utf8")
    .digest("base64url");
  return `${header}.${body}.${sig}`;
}

export function verifyWidgetToken(
  token: string,
  expected: { tenantId: string; origin?: string | null; ipHash?: string },
): boolean {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [header, body, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", getWidgetJwtSecret())
    .update(`${header}.${body}`, "utf8")
    .digest("base64url");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;

  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as {
      tenantId?: string;
      tid?: string;
      origin?: string;
      org?: string;
      ipHash?: string;
      exp?: number;
    };
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return false;
    const tokenTenantId = parsed.tenantId ?? parsed.tid;
    if (tokenTenantId !== expected.tenantId) return false;
    const tokenOrigin = parsed.origin ?? parsed.org;
    if (expected.origin && tokenOrigin) {
      const norm = expected.origin.trim().toLowerCase().replace(/\/$/, "");
      if (tokenOrigin !== norm) return false;
    }
    if (expected.ipHash && parsed.ipHash && parsed.ipHash !== expected.ipHash) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function generatePublishableKey(): string {
  return `pk_live_${crypto.randomBytes(18).toString("hex")}`;
}

/**
 * Verifies that an incoming request Origin matches the tenant's allowedOrigins
 * JSON array (supports exact origin match or wildcard "*").
 */
export function verifySdkOrigin(
  originHeader: string | null,
  allowedOriginsRaw: string | null | undefined,
): boolean {
  if (!allowedOriginsRaw) return true;
  let list: string[];
  try {
    const parsed = JSON.parse(allowedOriginsRaw);
    if (!Array.isArray(parsed) || parsed.length === 0) return true;
    list = parsed.map((o) => String(o).trim().toLowerCase()).filter(Boolean);
  } catch {
    return true;
  }

  if (list.includes("*")) return true;
  if (!originHeader) return false;

  const normalizedOrigin = originHeader.trim().toLowerCase().replace(/\/$/, "");
  return list.some((allowed) => allowed.replace(/\/$/, "") === normalizedOrigin);
}

export function buildSdkCorsHeaders(originHeader: string | null): HeadersInit {
  let allowedOrigin = "null";
  if (originHeader) {
    try {
      const parsed = new URL(originHeader);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        allowedOrigin = parsed.origin;
      }
    } catch {
      allowedOrigin = "null";
    }
  }
  return {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
    "Access-Control-Allow-Headers":
      "Content-Type, x-gimik-key, x-gimik-widget-token",
    Vary: "Origin",
  };
}

export async function authenticateSdkTenant(
  request: Request,
  options: { skipWidgetTokenCheck?: boolean } = {},
) {
  const url = new URL(request.url);
  const key =
    request.headers.get("x-gimik-key")?.trim() ||
    url.searchParams.get("key")?.trim() ||
    "";

  if (!key || !key.startsWith("pk_")) {
    return { ok: false as const, status: 401, error: "Invalid publishable key" };
  }

  let tenant = await prisma.tenant.findUnique({
    where: { publishableKey: key },
    include: {
      shop: {
        include: {
          widgetConfig: true,
          policyContext: true,
        },
      },
    },
  });

  // 24-hour dual-key grace period after pk_live_ rotation
  if (!tenant && typeof prisma.auditLog?.findFirst === "function") {
    try {
      const graceSince = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const recentRotations = await prisma.auditLog.findMany({
        where: {
          action: "API_KEY_ROTATED",
          createdAt: { gte: graceSince },
        },
        orderBy: { createdAt: "desc" },
        take: 10,
      });
      const matched = recentRotations.find((row) => {
        if (!row.metadataJson) return false;
        try {
          const meta = JSON.parse(row.metadataJson) as { previousKey?: string };
          return meta.previousKey === key;
        } catch {
          return false;
        }
      });
      if (matched?.tenantId) {
        tenant = await prisma.tenant.findUnique({
          where: { id: matched.tenantId },
          include: {
            shop: {
              include: {
                widgetConfig: true,
                policyContext: true,
              },
            },
          },
        });
      }
    } catch {
      // Ignore audit lookup errors in restricted/mocked environments
    }
  }

  if (!tenant) {
    return { ok: false as const, status: 401, error: "Unknown publishable key" };
  }

  let origin = request.headers.get("origin");
  if (!origin && request.method === "GET") {
    const referer = request.headers.get("referer");
    if (referer) {
      try {
        origin = new URL(referer).origin;
      } catch {
        // ignore invalid referer
      }
    }
  }

  const isSameOrigin =
    request.headers.get("sec-fetch-site") === "same-origin" ||
    (origin
      ? origin.trim().toLowerCase().replace(/\/$/, "") ===
        url.origin.toLowerCase()
      : false);
  if (!isSameOrigin && !verifySdkOrigin(origin, tenant.allowedOrigins)) {
    return { ok: false as const, status: 403, error: "Origin not allowed" };
  }

  if (!options.skipWidgetTokenCheck) {
    const widgetToken = request.headers.get("x-gimik-widget-token")?.trim();
    const requireToken = process.env.REQUIRE_WIDGET_SESSION_TOKEN === "true";
    if (widgetToken || requireToken) {
      if (
        !widgetToken ||
        !verifyWidgetToken(widgetToken, {
          tenantId: tenant.id,
          origin: origin || url.origin,
          ipHash: hashIpForToken(getClientIp(request)),
        })
      ) {
        return {
          ok: false as const,
          status: 401,
          error: "Invalid or expired widget session token",
        };
      }
    }
  }

  return { ok: true as const, tenant, origin };
}
