import crypto from "node:crypto";
import prisma from "../db.server";

export const SESSION_COOKIE_NAME = "gimik_session";
const MAGIC_LINK_TTL_MS = 15 * 60 * 1000;
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

function safeDecodeCookieComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function parseCookies(cookieHeader: string | null): Record<string, string> {
  if (!cookieHeader) return {};
  return Object.fromEntries(
    cookieHeader.split(";").map((part) => {
      const idx = part.indexOf("=");
      if (idx < 0) return ["", ""];
      return [
        part.slice(0, idx).trim(),
        safeDecodeCookieComponent(part.slice(idx + 1).trim()),
      ];
    }),
  );
}

export function getTrustedOrigin(request: Request): string {
  const url = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (forwardedHost) {
    const proto = forwardedProto === "http" || forwardedProto === "https" ? forwardedProto : url.protocol.replace(":", "");
    return `${proto}://${forwardedHost}`;
  }
  return url.origin;
}

export function buildSessionCookieHeader(
  rawSessionToken: string,
  maxAgeSeconds = 14 * 24 * 60 * 60,
): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawSessionToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

export function buildClearSessionCookieHeader(): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

/**
 * Generates a 15-minute single-use passwordless magic link and dispatches it via Resend
 * when RESEND_API_KEY is configured.
 */
export async function createMagicLink(params: {
  email: string;
  origin: string;
  tenantId?: string | null;
}): Promise<{ sent: boolean; devMagicUrl?: string }> {
  const email = params.email.trim().toLowerCase();
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(rawToken);

  await prisma.magicLinkToken.create({
    data: {
      email,
      tenantId: params.tenantId ?? null,
      tokenHash,
      expiresAt: new Date(Date.now() + MAGIC_LINK_TTL_MS),
    },
  });

  const magicUrl = `${params.origin}/auth/magic?token=${encodeURIComponent(rawToken)}`;
  const resendKey = process.env.RESEND_API_KEY;
  if (resendKey) {
    const fromEmail =
      process.env.DIGEST_FROM_EMAIL || "auth@faq-objection-buster.app";
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [email],
        subject: "Your Gimik AI sign-in link (valid for 15 minutes)",
        text: `Click to sign in to your Gimik AI workspace:\n\n${magicUrl}\n\nThis link expires in 15 minutes and can only be used once.`,
      }),
    });
    return { sent: res.ok };
  }

  return {
    sent: false,
    ...(process.env.NODE_ENV !== "production" ? { devMagicUrl: magicUrl } : {}),
  };
}

/**
 * Verifies a single-use magic link token, creates/finds User + TenantMember,
 * and issues a 14-day AuthSession.
 */
export async function verifyMagicLinkAndCreateSession(rawToken: string): Promise<{
  ok: true;
  sessionToken: string;
  cookieHeader: string;
  userId: string;
  tenantId: string;
  publishableKey: string;
} | { ok: false; error: string }> {
  const tokenHash = hashToken(rawToken.trim());
  const record = await prisma.magicLinkToken.findUnique({
    where: { tokenHash },
  });

  if (!record || record.usedAt || record.expiresAt.getTime() < Date.now()) {
    return { ok: false, error: "Magic link is invalid or expired." };
  }

  // Atomically claim the single-use token so concurrent requests cannot redeem it twice
  if (typeof prisma.magicLinkToken.updateMany === "function") {
    const claimed = await prisma.magicLinkToken.updateMany({
      where: {
        id: record.id,
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { usedAt: new Date() },
    });
    if (claimed.count === 0) {
      return { ok: false, error: "Magic link is invalid or expired." };
    }
  } else {
    await prisma.magicLinkToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    });
  }

  const user = await prisma.user.upsert({
    where: { email: record.email },
    update: {},
    create: { email: record.email },
  });

  let tenantId = record.tenantId;
  if (!tenantId) {
    const existingMember = await prisma.tenantMember.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: "asc" },
    });
    tenantId = existingMember?.tenantId ?? null;
  }

  if (!tenantId) {
    return {
      ok: false,
      error: "No store workspace linked to this email yet. Connect a store at /connect first.",
    };
  }

  await prisma.tenantMember.upsert({
    where: { tenantId_userId: { tenantId, userId: user.id } },
    update: {},
    create: { tenantId, userId: user.id, role: "OWNER" },
  });

  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { publishableKey: true },
  });

  const rawSessionToken = crypto.randomBytes(32).toString("hex");
  await prisma.authSession.create({
    data: {
      userId: user.id,
      tenantId,
      tokenHash: hashToken(rawSessionToken),
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    },
  });

  return {
    ok: true,
    sessionToken: rawSessionToken,
    cookieHeader: buildSessionCookieHeader(rawSessionToken),
    userId: user.id,
    tenantId,
    publishableKey: tenant?.publishableKey || "",
  };
}

/**
 * Resolves a standalone web session from the HttpOnly `gimik_session` cookie.
 */
export async function resolveStandaloneSession(request: Request): Promise<{
  userId: string;
  tenantId: string;
  role: string;
  platform: "STANDALONE";
} | null> {
  const cookies = parseCookies(request.headers.get("cookie"));
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return null;

  const session = await prisma.authSession.findUnique({
    where: { tokenHash: hashToken(rawToken) },
  });
  if (!session || session.expiresAt.getTime() < Date.now()) {
    return null;
  }

  const membership = await prisma.tenantMember.findUnique({
    where: {
      tenantId_userId: { tenantId: session.tenantId, userId: session.userId },
    },
  });

  return {
    userId: session.userId,
    tenantId: session.tenantId,
    role: membership?.role || "OWNER",
    platform: "STANDALONE",
  };
}
