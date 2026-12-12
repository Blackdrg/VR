import crypto from "node:crypto";
import type { ActionFunctionArgs } from "react-router";
import { Form, useActionData } from "react-router";
import prisma from "../db.server";
import { recordAuditLog } from "../utils/audit.server";
import { encryptCredentials } from "../utils/crypto.server";
import { generatePublishableKey } from "../utils/sdk-auth.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const form = await request.formData();
  const storeName = String(form.get("storeName") || "").trim();
  const platform = String(form.get("platform") || "WOOCOMMERCE").trim();
  const storeUrl = String(form.get("storeUrl") || "").trim();
  const allowedOrigin = String(form.get("allowedOrigin") || "").trim();
  const apiKeyOrToken = String(form.get("apiKeyOrToken") || "").trim();
  const apiSecret = String(form.get("apiSecret") || "").trim();

  if (!storeName || !storeUrl) {
    return { error: "Store name and Store URL are required." };
  }

  let parsedHost: string;
  try {
    const parsedUrl = new URL(storeUrl);
    if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
      return { error: "Please enter a valid https:// Store URL." };
    }
    parsedHost = parsedUrl.host;
  } catch {
    return { error: "Please enter a valid https:// Store URL." };
  }

  const publishableKey = generatePublishableKey();
  const webhookSecret = `whsec_${crypto.randomBytes(18).toString("hex")}`;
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

  let tenant: { id: string };
  try {
    tenant = await prisma.tenant.create({
      data: {
        name: storeName,
        publishableKey,
        allowedOrigins,
        shop: {
          create: {
            shopDomain: parsedHost,
          },
        },
        storeConnections: {
          create: {
            platform,
            externalStoreId: parsedHost,
            storeUrl,
            credentialsEnc,
            webhookSecret,
          },
        },
      },
    });
  } catch (err: unknown) {
    const code =
      typeof err === "object" && err !== null && "code" in err
        ? (err as { code?: string }).code
        : undefined;
    if (code === "P2002") {
      return { error: `Store ${parsedHost} is already connected.` };
    }
    throw err;
  }

  await recordAuditLog({
    tenantId: tenant.id,
    actor: "self_serve_onboarding",
    action: "TENANT_CREATED",
    resource: `StoreConnection:${platform}:${parsedHost}`,
  });

  const origin = new URL(request.url).origin;
  return {
    created: true,
    publishableKey,
    webhookSecret,
    webhookUrl: `${origin}/webhooks/woocommerce?storeId=${encodeURIComponent(parsedHost)}`,
    embedSnippet: `<div data-gimik-key="${publishableKey}" data-product-id="YOUR_PRODUCT_ID" data-api-base="${origin}" data-mode="chat"></div>\n<script src="${origin}/sdk/gimik-sdk.js" defer></script>`,
  };
};

export default function ConnectStorePage() {
  const data = useActionData<typeof action>();

  return (
    <main
      style={{
        maxWidth: "680px",
        margin: "40px auto",
        padding: "0 20px",
        fontFamily: "system-ui, sans-serif",
      }}
    >
      <h1>Connect Your Store to Gimik Omnichannel AI</h1>
      <p>
        Connect WooCommerce, BigCommerce, or a custom headless storefront and
        generate your Shadow DOM embed key.
      </p>

      {data?.error && (
        <p style={{ color: "#dc2626", fontWeight: 600 }}>{data.error}</p>
      )}

      {data?.created && (
        <div
          style={{
            padding: "16px",
            background: "#f0fdf4",
            border: "1px solid #86efac",
            borderRadius: "8px",
            marginBottom: "24px",
          }}
        >
          <strong>Connected!</strong> Your publishable key:
          <pre style={{ overflowX: "auto" }}>{data.publishableKey}</pre>
          <p style={{ margin: "8px 0 12px" }}>
            <a
              href="/login"
              style={{ fontWeight: 600, color: "#0f172a" }}
            >
              Sign in to Dashboard →
            </a>
            {" · "}
            <a
              href={`/demo.html?key=${encodeURIComponent(data.publishableKey)}`}
              style={{ fontWeight: 600, color: "#15803d" }}
            >
              Open Live Widget Demo with this key →
            </a>
            {" · "}
            <a
              href={`/pricing?key=${encodeURIComponent(data.publishableKey)}`}
              style={{ fontWeight: 600, color: "#111827" }}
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
          Store Name
          <input
            name="storeName"
            required
            placeholder="Acme Outdoor Gear"
            style={{ width: "100%", padding: "8px", marginTop: "4px" }}
          />
        </label>

        <label>
          Platform
          <select
            name="platform"
            style={{ width: "100%", padding: "8px", marginTop: "4px" }}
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
            style={{ width: "100%", padding: "8px", marginTop: "4px" }}
          />
        </label>

        <label>
          Allowed Origin (CORS)
          <input
            name="allowedOrigin"
            type="url"
            placeholder="https://store.example.com"
            style={{ width: "100%", padding: "8px", marginTop: "4px" }}
          />
        </label>

        <label>
          API Key / Access Token / Feed URL
          <input
            name="apiKeyOrToken"
            placeholder="ck_... or BigCommerce token or JSON feed URL"
            style={{ width: "100%", padding: "8px", marginTop: "4px" }}
          />
        </label>

        <label>
          API Secret (if applicable)
          <input
            name="apiSecret"
            type="password"
            placeholder="cs_..."
            style={{ width: "100%", padding: "8px", marginTop: "4px" }}
          />
        </label>

        <button
          type="submit"
          style={{
            padding: "10px 16px",
            background: "#111827",
            color: "#fff",
            border: 0,
            borderRadius: "6px",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Create Connection &amp; Generate SDK Key
        </button>
      </Form>
    </main>
  );
}
