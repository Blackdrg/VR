import crypto from "node:crypto";
import { redirect } from "react-router";
import prisma from "../db.server";
import {
  SESSION_COOKIE_NAME,
  hashToken,
} from "../utils/auth-context.server";

export interface AuthContext {
  tenantId: string;
  userId: string | null;
  role: "OWNER" | "ADMIN" | "VIEWER";
  platform: "SHOPIFY" | "STANDALONE";
}

function parseCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

function verifyShopifySessionJwt(
  token: string,
  secret: string,
  audience?: string,
): { dest?: string; aud?: string; exp?: number } | null {
  const parts = token.split(".");
  if (parts.length !== 3 || !secret) return null;
  const [header, body, sig] = parts;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${header}.${body}`, "utf8")
    .digest("base64url");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(
      Buffer.from(body, "base64url").toString("utf8"),
    ) as { dest?: string; aud?: string; exp?: number };
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    if (audience && payload.aud && payload.aud !== audience) return null;
    return payload;
  } catch {
    return null;
  }
}

/**
 * Unified Dual-Auth Middleware for `/app/*`:
 * Path A: Embedded Shopify App Bridge Bearer JWT
 * Path B: Standalone `gimik_session` HttpOnly cookie
 */
export async function requireDashboardAuth(
  request: Request,
): Promise<AuthContext> {
  const authHeader = request.headers.get("Authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice(7);
    const payload = verifyShopifySessionJwt(
      token,
      process.env.SHOPIFY_API_SECRET || "",
      process.env.SHOPIFY_API_KEY,
    );
    if (!payload?.dest) {
      throw redirect("/auth/login");
    }

    const shopDomain = new URL(String(payload.dest)).hostname;
    const shop = await prisma.shop.findUnique({
      where: { shopDomain },
      select: { tenantId: true },
    });

    if (!shop?.tenantId) throw redirect("/auth/login");
    return {
      tenantId: shop.tenantId,
      userId: null,
      role: "OWNER",
      platform: "SHOPIFY",
    };
  }

  const rawToken = parseCookie(
    request.headers.get("Cookie"),
    SESSION_COOKIE_NAME,
  );
  if (!rawToken) throw redirect("/login");

  const session = await prisma.authSession.findUnique({
    where: { tokenHash: hashToken(rawToken) },
    include: {
      user: {
        include: { memberships: true },
      },
    },
  });

  if (!session || session.expiresAt < new Date()) {
    throw redirect("/login");
  }

  const membership = session.user.memberships.find(
    (m) => m.tenantId === session.tenantId,
  );
  if (!membership) throw redirect("/login");

  const role =
    membership.role === "ADMIN" || membership.role === "VIEWER"
      ? membership.role
      : "OWNER";

  return {
    tenantId: session.tenantId,
    userId: session.userId,
    role,
    platform: "STANDALONE",
  };
}
