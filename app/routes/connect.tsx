import crypto from "node:crypto";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { data, Form, useActionData, useLoaderData } from "react-router";
import prisma from "../db.server";
import { PRO_MONTHLY_CAP } from "../services/billing.server";
import { checkRateLimitAsync } from "../services/ratelimit.server";
import { recordAuditLog } from "../utils/audit.server";
import { decryptCredentials, encryptCredentials } from "../utils/crypto.server";
import { getClientIp } from "../utils/proxy-hmac.server";
import { buildSessionCookieHeader, createMagicLink, getTrustedOrigin, hashToken } from "../utils/auth-context.server";
import { TERMS_VERSION } from "../utils/legal";
import { generatePublishableKey } from "../utils/sdk-auth.server";
import { verifyDomainControl } from "../services/pdp-auditor.server";

const PENDING_SIGNUP_TTL_MS = 15 * 60 * 1000;

interface PendingSignupPayload {
  storeName: string;
  ownerEmail: string;
  platform: "WOOCOMMERCE" | "BIGCOMMERCE" | "CUSTOM";
  storeUrl: string;
  parsedHost: string;
  allowedOrigins: string;
  credentialsEnc: string;
  domainVerifyToken: string;
  expiresAt: number;
}



export const action = async ({ request }: ActionFunctionArgs) => {
  const rate = await checkRateLimitAsync(`connect:${getClientIp(request)}`, 5, 60_000);
  if (!rate.allowed) {
    return { error: "Too many store connection attempts. Please wait a minute and try again." };
  }

  const form = await request.formData();
  const intent = String(form.get("intent") || "").trim();
  if (intent === "verify_domain") {
    const pendingId = String(form.get("pendingId") || "").trim();
    const magicToken = String(form.get("magicToken") || "").trim();
    if (!pendingId || !magicToken) {
      return {
        pendingVerification: true,
        pendingId,
        magicToken,
        error: "Missing verification token or pending signup ID. Please open the link from your email again.",
      };
    }

    const record = await prisma.pendingSignup.findUnique({ where: { id: pendingId } });
    if (!record || record.expiresAt <= new Date()) {
      return {
        error: "Pending signup has expired or was not found. Please start again.",
      };
    }

    let payload: PendingSignupPayload;
    try {
      const decrypted = decryptCredentials(record.signupToken);
      if (!decrypted || typeof decrypted.payload !== "string") {
        return { error: "Invalid or tampered pending signup." };
      }
      payload = JSON.parse(decrypted.payload) as PendingSignupPayload;
    } catch {
      return { error: "Invalid or tampered pending signup." };
    }

    const tokenHash = crypto.createHash("sha256").update(magicToken).digest("hex");
    const magicRecord = await prisma.magicLinkToken.findUnique({ where: { tokenHash } });
    if (!magicRecord || magicRecord.usedAt || magicRecord.expiresAt < new Date()) {
      return {
        pendingVerification: true,
        pendingId,
        magicToken,
        ownerEmail: payload.ownerEmail,
        parsedHost: payload.parsedHost,
        domainVerifyToken: payload.domainVerifyToken,
        error: "Email verification link is invalid or expired.",
      };
    }

    const domainOk = await verifyDomainControl(payload.parsedHost, payload.domainVerifyToken);
    if (!domainOk) {
      return {
        pendingVerification: true,
        pendingId,
        magicToken,
        ownerEmail: payload.ownerEmail,
        parsedHost: payload.parsedHost,
        domainVerifyToken: payload.domainVerifyToken,
        error: `Domain control not verified for ${payload.parsedHost}. Add TXT _gimik-verify.${payload.parsedHost} = gimik-verify=${payload.domainVerifyToken} or host /.well-known/gimik-verify.txt.`,
      };
    }

    const claimed = await prisma.magicLinkToken.updateMany({
      where: { id: magicRecord.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (claimed.count === 0) {
      return { error: "This verification link has already been used." };
    }

    const publishableKey = generatePublishableKey();
    const webhookSecret = crypto.randomBytes(24).toString("hex");
    const trialEndsAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
    const tenant = await prisma.tenant.create({
      data: {
        name: payload.storeName,
        publishableKey,
        allowedOrigins: payload.allowedOrigins || null,
        planTier: "PRO",
        monthlyQuestionCap: PRO_MONTHLY_CAP,
        subscriptionStatus: "TRIALING",
        graceEndsAt: trialEndsAt,
        shop: {
          create: {
            shopDomain: payload.parsedHost,
            planTier: "PRO",
            monthlyQuestionCap: PRO_MONTHLY_CAP,
          },
        },
        storeConnections: {
          create: {
            platform: payload.platform,
            externalStoreId: payload.parsedHost,
            storeUrl: payload.storeUrl,
            credentialsEnc: payload.credentialsEnc,
            webhookSecret,
          },
        },
      },
    });

    await prisma.magicLinkToken.update({
      where: { id: magicRecord.id },
      data: { tenantId: tenant.id },
    });
    await prisma.pendingSignup.delete({ where: { id: pendingId } }).catch(() => {});

    await recordAuditLog({
      tenantId: tenant.id,
      actor: "self_serve_onboarding",
      action: "TENANT_CREATED",
      resource: `StoreConnection:${payload.platform}:${payload.parsedHost}`,
    });

    await recordAuditLog({
      tenantId: tenant.id,
      actor: payload.ownerEmail,
      action: "TERMS_ACCEPTED",
      resource: `Terms:${TERMS_VERSION}`,
      metadata: {
        termsVersion: TERMS_VERSION,
        acceptedAt: new Date().toISOString(),
      },
    });

    const user = await prisma.user.upsert({
      where: { email: payload.ownerEmail },
      update: {},
      create: { email: payload.ownerEmail },
    });
    await prisma.tenantMember.upsert({
      where: { tenantId_userId: { tenantId: tenant.id, userId: user.id } },
      update: {},
      create: { tenantId: tenant.id, userId: user.id, role: "OWNER" },
    });
    const rawSessionToken = crypto.randomBytes(32).toString("hex");
    await prisma.authSession.create({
      data: {
        userId: user.id,
        tenantId: tenant.id,
        tokenHash: hashToken(rawSessionToken),
        expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
      },
    });

    const origin = getTrustedOrigin(request);
    return data(
      {
        verified: true as const,
        created: true,
        ownerEmail: payload.ownerEmail,
        publishableKey,
        webhookSecret,
        webhookUrl: `${origin}/webhooks/woocommerce?storeId=${encodeURIComponent(payload.parsedHost)}`,
        embedSnippet: `<div data-gimik-key="${publishableKey}" data-product-id="YOUR_PRODUCT_ID" data-api-base="${origin}" data-mode="chat"></div>\n<script src="${origin}/sdk/v1/gimik-sdk.js" defer></script>`,
      },
      {
        headers: {
          "Set-Cookie": buildSessionCookieHeader(rawSessionToken),
        },
      },
    );
  }

  const storeName = String(form.get("storeName") || "").trim();
  const ownerEmail = String(form.get("ownerEmail") || "").trim().toLowerCase();
  const platform = String(form.get("platform") || "WOOCOMMERCE").trim();
  const storeUrl = String(form.get("storeUrl") || "").trim();
  const allowedOrigin = String(form.get("allowedOrigin") || "").trim();
  const apiKeyOrToken = String(form.get("apiKeyOrToken") || "").trim();
  const apiSecret = String(form.get("apiSecret") || "").trim();

  if (!storeName || !storeUrl) {
    return { error: "Store name and Store URL are required." };
  }
  if (!ownerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) {
    return { error: "A valid owner email address is required." };
  }
  if (form.get("acceptTerms") !== "on") {
    return {
      error: "You must agree to the Terms of Service and Privacy Policy to continue.",
    };
  }

  let parsedHost: string;
  try {
    const parsedUrl = new URL(storeUrl);
    if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
      return { error: "Please enter a valid https:// Store URL." };
    }
    parsedHost = parsedUrl.host.toLowerCase();
    // Shopify installs look shops up by this domain, so it must not be claimable here
    if (/\.myshopify\.com\.?(:\d+)?$/.test(parsedHost)) {
      return {
        error: "Shopify stores connect by installing the app from Shopify.",
      };
    }
  } catch {
    return { error: "Please enter a valid https:// Store URL." };
  }

  const allowedOrigins = allowedOrigin
    ? JSON.stringify([allowedOrigin])
    : null;
  let credentialsEnc: string | null = null;
  if (apiKeyOrToken || apiSecret) {
    try {
      credentialsEnc = encryptCredentials({
        consumerKey: apiKeyOrToken,
        accessToken: apiKeyOrToken,
        consumerSecret: apiSecret,
        feedUrl: apiKeyOrToken,
      });
    } catch {
      return {
        error:
          "Server encryption key is not configured. Set CREDENTIALS_ENCRYPTION_KEY or SHOPIFY_API_SECRET.",
      };
    }
  }

  const origin = getTrustedOrigin(request);
  const domainVerifyToken = crypto.randomBytes(16).toString("hex");
  const pendingPayload: PendingSignupPayload = {
    storeName,
    ownerEmail,
    platform: platform as "WOOCOMMERCE" | "BIGCOMMERCE" | "CUSTOM",
    storeUrl,
    parsedHost,
    allowedOrigins: allowedOrigins ?? "",
    credentialsEnc: credentialsEnc ?? "",
    domainVerifyToken,
    expiresAt: Date.now() + PENDING_SIGNUP_TTL_MS,
  };
  const signupToken = encryptCredentials({ payload: JSON.stringify(pendingPayload) });
  const pendingId = crypto.randomBytes(16).toString("hex");
  await prisma.pendingSignup.create({
    data: {
      id: pendingId,
      signupToken,
      expiresAt: new Date(pendingPayload.expiresAt),
    },
  });
  const magic = await createMagicLink({
    email: ownerEmail,
    origin,
    pendingId,
  });

  return {
    pendingVerification: true,
    pendingId,
    ownerEmail,
    parsedHost,
    domainVerifyToken,
    signupToken,
    magicLinkSent: magic.sent,
    devMagicUrl: magic.devMagicUrl,
  };
};

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const pendingId = url.searchParams.get("pending") || "";
  const magicToken = url.searchParams.get("magicToken") || "";
  if (pendingId && !url.searchParams.get("verify")) {
    const record = await prisma.pendingSignup.findUnique({
      where: { id: pendingId },
    });
    if (record && record.expiresAt > new Date()) {
      try {
        const decrypted = decryptCredentials(record.signupToken);
        const payload = JSON.parse(String(decrypted?.payload || "{}")) as PendingSignupPayload;
        if (payload.expiresAt && Date.now() <= payload.expiresAt) {
          return {
            pendingVerification: true,
            pendingId,
            magicToken,
            ownerEmail: payload.ownerEmail,
            parsedHost: payload.parsedHost,
            domainVerifyToken: payload.domainVerifyToken,
            signupToken: record.signupToken,
          };
        }
      } catch {
        // Ignore invalid/expired pending signup
      }
    }
  }
  const token = url.searchParams.get("token") || url.searchParams.get("magicToken");
  const signup = url.searchParams.get("signup") || url.searchParams.get("signupToken");
  if (!token || !signup) {
    return { verified: false as const };
  }

  let payload: PendingSignupPayload;
  try {
    const decrypted = decryptCredentials(signup);
    if (!decrypted || typeof decrypted.payload !== "string") {
      return { verified: false as const, error: "Invalid or tampered signup token." };
    }
    payload = JSON.parse(decrypted.payload) as PendingSignupPayload;
  } catch {
    return { verified: false as const, error: "Invalid or tampered signup token." };
  }

  if (Date.now() > payload.expiresAt) {
    return { verified: false as const, error: "Pending signup has expired. Please start again." };
  }

  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const magicRecord = await prisma.magicLinkToken.findUnique({
    where: { tokenHash },
  });
  if (!magicRecord || magicRecord.usedAt || magicRecord.expiresAt < new Date()) {
    return { verified: false as const, error: "Email verification link is invalid or expired." };
  }

  const domainOk = await verifyDomainControl(payload.parsedHost, payload.domainVerifyToken);
  if (!domainOk) {
    return {
      verified: false as const,
      error: `Domain control not verified for ${payload.parsedHost}. Add TXT _gimik-verify.${payload.parsedHost} = gimik-verify=${payload.domainVerifyToken} or host /.well-known/gimik-verify.txt.`,
    };
  }

  const claimed = await prisma.magicLinkToken.updateMany({
    where: { id: magicRecord.id, usedAt: null },
    data: { usedAt: new Date() },
  });
  if (claimed.count === 0) {
    return { verified: false as const, error: "Magic link has already been used." };
  }

  const publishableKey = generatePublishableKey();
  const webhookSecret = crypto.randomBytes(24).toString("hex");
  const trialEndsAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

  let tenant;
  try {
    tenant = await prisma.tenant.create({
      data: {
        name: payload.storeName,
        supportEmail: payload.ownerEmail,
        publishableKey,
        allowedOrigins: payload.allowedOrigins,
        planTier: "PRO",
        monthlyQuestionCap: PRO_MONTHLY_CAP,
        subscriptionStatus: "TRIALING",
        graceEndsAt: trialEndsAt,
        shop: {
          create: {
            shopDomain: payload.parsedHost,
            planTier: "PRO",
            monthlyQuestionCap: PRO_MONTHLY_CAP,
          },
        },
        storeConnections: {
          create: {
            platform: payload.platform,
            externalStoreId: payload.parsedHost,
            storeUrl: payload.storeUrl,
            credentialsEnc: payload.credentialsEnc,
            webhookSecret,
          },
        },
      },
    });
  } catch (err) {
    await prisma.magicLinkToken.update({
      where: { id: magicRecord.id },
      data: { usedAt: null },
    });
    if ((err as { code?: string })?.code === "P2002") {
      return {
        error: "This store domain is already connected. Please sign in to manage it.",
        pendingVerification: true,
        pendingId,
        ownerEmail: payload.ownerEmail,
        parsedHost: payload.parsedHost,
        domainVerifyToken: payload.domainVerifyToken,
      };
    }
    throw err;
  }

  await prisma.magicLinkToken.update({
    where: { id: magicRecord.id },
    data: { tenantId: tenant.id },
  });

  await recordAuditLog({
    tenantId: tenant.id,
    actor: "self_serve_onboarding",
    action: "TENANT_CREATED",
    resource: `StoreConnection:${payload.platform}:${payload.parsedHost}`,
  });

  const user = await prisma.user.upsert({
    where: { email: payload.ownerEmail },
    update: {},
    create: { email: payload.ownerEmail },
  });
  await prisma.tenantMember.upsert({
    where: { tenantId_userId: { tenantId: tenant.id, userId: user.id } },
    update: {},
    create: { tenantId: tenant.id, userId: user.id, role: "OWNER" },
  });
  const rawSessionToken = crypto.randomBytes(32).toString("hex");
  await prisma.authSession.create({
    data: {
      userId: user.id,
      tenantId: tenant.id,
      tokenHash: hashToken(rawSessionToken),
      expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
    },
  });

  const origin = getTrustedOrigin(request);
  return data(
    {
      verified: true as const,
      created: true,
      ownerEmail: payload.ownerEmail,
      publishableKey,
      webhookSecret,
      webhookUrl: `${origin}/webhooks/woocommerce?storeId=${encodeURIComponent(payload.parsedHost)}`,
      embedSnippet: `<div data-gimik-key="${publishableKey}" data-product-id="YOUR_PRODUCT_ID" data-api-base="${origin}" data-mode="chat"></div>\n<script src="${origin}/sdk/v1/gimik-sdk.js" defer></script>`,
    },
    {
      headers: {
        "Set-Cookie": buildSessionCookieHeader(rawSessionToken),
      },
    },
  );
}

interface ConnectViewData {
  error?: string;
  created?: boolean;
  pendingVerification?: boolean;
  pendingId?: string;
  magicToken?: string;
  parsedHost?: string;
  domainVerifyToken?: string;
  signupToken?: string;
  ownerEmail?: string;
  magicLinkSent?: boolean;
  devMagicUrl?: string;
  publishableKey?: string;
  webhookSecret?: string;
  webhookUrl?: string;
  embedSnippet?: string;
}

export default function ConnectStorePage() {
  const actionData = useActionData<typeof action>();
  const loaderData = useLoaderData<typeof loader>();
  const data = (actionData ?? loaderData) as ConnectViewData | undefined;

  return (
    <div style={{ minHeight: "100vh", background: "var(--p-color-bg)", padding: "40px 20px", boxSizing: "border-box" }}>
    <main
      style={{
        maxWidth: "680px",
        margin: "0 auto",
        padding: "28px",
        background: "var(--p-color-bg-surface)",
        border: "1px solid rgba(15, 23, 42, 0.08)",
        borderRadius: "12px",
        fontFamily: "Inter, system-ui, sans-serif",
        color: "var(--p-color-text)",
      }}
    >
      <h1>Connect Your Store to Gimik Omnichannel AI</h1>
      <p>
        Connect WooCommerce, BigCommerce, or a custom headless storefront and
        generate your Shadow DOM embed key.
      </p>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, 1fr)",
          gap: "8px",
          marginBottom: "20px",
          fontSize: "12px",
          fontWeight: 600,
        }}
      >
        <div style={{ padding: "8px 10px", borderRadius: "8px", background: data?.created ? "var(--p-color-text)" : "var(--p-color-bg-fill-brand)", color: data?.created ? "var(--p-color-text)" : "var(--p-color-bg-surface)", border: "1px solid var(--p-color-border)" }}>
          1. Store Info
        </div>
        <div style={{ padding: "8px 10px", borderRadius: "8px", background: data?.created ? "var(--p-color-bg-fill-brand)" : "var(--p-color-bg-surface-secondary)", color: data?.created ? "var(--p-color-bg-surface)" : "var(--p-color-text-secondary)", border: "1px solid var(--p-color-border)" }}>
          2. Copy Snippet
        </div>
        <div style={{ padding: "8px 10px", borderRadius: "8px", background: "var(--p-color-bg-surface-secondary)", color: "var(--p-color-text-secondary)", border: "1px solid var(--p-color-border)" }}>
          3. Test First AI Answer
        </div>
      </div>

      {data?.error && (
        <p style={{ color: "var(--p-color-text-critical)", fontWeight: 600 }}>{data.error}</p>
      )}

      {data?.pendingVerification && !data?.created && (
        <div
          style={{
            padding: "16px",
            background: "var(--p-color-bg-surface-secondary)",
            border: "1px solid var(--p-color-border)",
            borderRadius: "8px",
            marginBottom: "24px",
          }}
        >
          <strong>Verify your email &amp; domain</strong>
          <p style={{ margin: "8px 0" }}>
            We sent a sign-in link to <strong>{data.ownerEmail}</strong>.
          </p>
          {data.devMagicUrl && (
            <p style={{ margin: "8px 0", fontSize: "13px" }}>
              Dev magic link: <a href={data.devMagicUrl}>{data.devMagicUrl}</a>
            </p>
          )}
          <p style={{ margin: "8px 0", fontSize: "13px" }}>
            To prove domain ownership for <strong>{data.parsedHost}</strong>, add a DNS TXT record at{" "}
            <code>_gimik-verify.{data.parsedHost}</code> or host{" "}
            <code>https://{data.parsedHost}/.well-known/gimik-verify.txt</code> with value:
          </p>
          <pre style={{ overflowX: "auto", padding: "8px" }}>{data.domainVerifyToken}</pre>
          <Form method="post">
            <input type="hidden" name="intent" value="verify_domain" />
            <input type="hidden" name="pendingId" value={data.pendingId || ""} />
            <input type="hidden" name="magicToken" value={data.magicToken || ""} />
            <button
              type="submit"
              style={{
                display: "inline-block",
                marginTop: "8px",
                padding: "10px 16px",
                background: "var(--p-color-bg-fill-brand)",
                color: "var(--p-color-bg-surface)",
                border: "none",
                borderRadius: "8px",
                cursor: "pointer",
                fontWeight: 600,
              }}
            >
              Verify Domain &amp; Complete Setup
            </button>
          </Form>
        </div>
      )}

      {data?.created && (
        <div
          style={{
            padding: "16px",
            background: "var(--p-color-bg-surface-success)",
            border: "1px solid var(--p-color-text)",
            borderRadius: "8px",
            marginBottom: "24px",
          }}
        >
          <strong>Connected!</strong> Your publishable key:
          <pre style={{ overflowX: "auto" }}>{data.publishableKey}</pre>
          <p style={{ margin: "8px 0 12px" }}>
            <a
              href="/login"
              style={{ fontWeight: 600, color: "var(--p-color-text)" }}
            >
              Sign in to Dashboard →
            </a>
            {" · "}
            <a
              href={`/demo.html?key=${encodeURIComponent(data.publishableKey ?? "")}`}
              style={{ fontWeight: 600, color: "var(--p-color-text-success)" }}
            >
              Open Live Widget Demo with this key →
            </a>
            {" · "}
            <a
              href={`/pricing?key=${encodeURIComponent(data.publishableKey ?? "")}`}
              style={{ fontWeight: 600, color: "var(--p-color-text)" }}
            >
              Upgrade / Manage Billing →
            </a>
          </p>
          <strong>Embed snippet:</strong>
          <pre style={{ overflowX: "auto", fontSize: "12px" }}>
            {data.embedSnippet}
          </pre>
        </div>
      )}

      <Form
        method="post"
        style={{ display: "flex", flexDirection: "column", gap: "12px" }}
      >
        <label>
          Owner Email
          <input name="ownerEmail" type="email" required placeholder="founder@acme.com" style={{ width: "100%", padding: "10px 12px", marginTop: "4px", border: "1px solid var(--gimik-border)", borderRadius: "var(--gimik-radius-sm)", background: "var(--gimik-surface)", color: "var(--gimik-ink)", boxSizing: "border-box" }} />
        </label>

        <label>
          Store Name
          <input
            name="storeName"
            required
            placeholder="Acme Outdoor Gear"
            style={{ width: "100%", padding: "10px 12px", marginTop: "4px", border: "1px solid var(--gimik-border)", borderRadius: "var(--gimik-radius-sm)", background: "var(--gimik-surface)", color: "var(--gimik-ink)", boxSizing: "border-box" }}
          />
        </label>

        <label>
          Platform
          <select
            name="platform"
            style={{ width: "100%", padding: "10px 12px", marginTop: "4px", border: "1px solid var(--gimik-border)", borderRadius: "var(--gimik-radius-sm)", background: "var(--gimik-surface)", color: "var(--gimik-ink)", boxSizing: "border-box" }}
          >
            <option value="WOOCOMMERCE">WooCommerce (REST API v3)</option>
            <option value="BIGCOMMERCE">BigCommerce (Catalog API v3)</option>
            <option value="CUSTOM_API">Custom / Headless JSON Feed</option>
          </select>
        </label>

        <label>
          Store URL
          <input
            name="storeUrl"
            type="url"
            required
            placeholder="https://store.example.com"
            style={{ width: "100%", padding: "10px 12px", marginTop: "4px", border: "1px solid var(--gimik-border)", borderRadius: "var(--gimik-radius-sm)", background: "var(--gimik-surface)", color: "var(--gimik-ink)", boxSizing: "border-box" }}
          />
        </label>

        <label>
          Allowed Origin (CORS)
          <input
            name="allowedOrigin"
            type="url"
            placeholder="https://store.example.com"
            style={{ width: "100%", padding: "10px 12px", marginTop: "4px", border: "1px solid var(--gimik-border)", borderRadius: "var(--gimik-radius-sm)", background: "var(--gimik-surface)", color: "var(--gimik-ink)", boxSizing: "border-box" }}
          />
        </label>

        <label>
          API Key / Access Token / Feed URL
          <input
            name="apiKeyOrToken"
            placeholder="ck_... or BigCommerce token or JSON feed URL"
            style={{ width: "100%", padding: "10px 12px", marginTop: "4px", border: "1px solid var(--gimik-border)", borderRadius: "var(--gimik-radius-sm)", background: "var(--gimik-surface)", color: "var(--gimik-ink)", boxSizing: "border-box" }}
          />
        </label>

        <label>
          API Secret (if applicable)
          <input
            name="apiSecret"
            type="password"
            placeholder="cs_..."
            style={{ width: "100%", padding: "10px 12px", marginTop: "4px", border: "1px solid var(--gimik-border)", borderRadius: "var(--gimik-radius-sm)", background: "var(--gimik-surface)", color: "var(--gimik-ink)", boxSizing: "border-box" }}
          />
        </label>

        <label
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: "8px",
            fontSize: "13px",
            lineHeight: 1.45,
          }}
        >
          <input
            type="checkbox"
            name="acceptTerms"
            required
            style={{ marginTop: "3px" }}
          />
          <span>
            I agree to the{" "}
            <a href="/terms" target="_blank" rel="noreferrer">
              Terms of Service
            </a>
            ,{" "}
            <a href="/privacy" target="_blank" rel="noreferrer">
              Privacy Policy
            </a>
            , and{" "}
            <a href="/dpa" target="_blank" rel="noreferrer">
              Data Processing Agreement
            </a>
            .
          </span>
        </label>

        <button
          type="submit"
          style={{
            padding: "10px 16px",
            background: "var(--p-color-bg-fill-brand)",
            color: "var(--p-color-bg-surface)",
            border: 0,
            borderRadius: "8px",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Create Connection &amp; Generate SDK Key
        </button>
      </Form>
    </main>
    </div>
  );
}
