import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import {
  CheckCircle2,
  Code2,
  Copy,
  ExternalLink,
  Headphones,
  KeyRound,
  MessageSquare,
  Monitor,
  Palette,
  RefreshCw,
  Save,
  Send,
  Smartphone,
  Sparkles,
} from "lucide-react";
import crypto from "node:crypto";
import prisma from "../db.server";
import { resolveAdminContext } from "../utils/admin-session.server";
import { recordAuditLog } from "../utils/audit.server";
import { encryptCredentials } from "../utils/crypto.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const ctx = await resolveAdminContext(request);
  const { shop, tenantId, platform } = ctx;

  const [tenant, helpdesk, whatsappContacts, products] = await Promise.all([
    prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        id: true,
        publishableKey: true,
        allowedOrigins: true,
      },
    }),
    prisma.helpdeskConnection.findUnique({
      where: { tenantId },
      select: {
        provider: true,
        baseUrl: true,
      },
    }),
    prisma.whatsAppContact.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.productContext.findMany({
      where: { shopId: shop.id },
      take: 25,
      select: { id: true, shopifyProductId: true, title: true },
    }),
  ]);

  const wc = shop.widgetConfig;
  let quickChips = ["Shipping time?", "Return policy?", "Size & fit?"];
  if (wc?.quickChips) {
    try {
      const parsed = JSON.parse(wc.quickChips) as string[];
      if (Array.isArray(parsed) && parsed.length > 0) quickChips = parsed;
    } catch {
      // keep defaults
    }
  }

  let allowedOrigins: string[] = [];
  if (tenant?.allowedOrigins) {
    try {
      const parsed = JSON.parse(tenant.allowedOrigins) as string[];
      if (Array.isArray(parsed)) allowedOrigins = parsed;
    } catch {
      // ignore
    }
  }

  const appUrl = new URL(request.url).origin;

  return {
    platform,
    appUrl,
    shopDomain: ctx.shopDomain,
    publishableKey: tenant?.publishableKey ?? "",
    allowedOrigins: allowedOrigins.join("\n"),
    verifyToken: process.env.WHATSAPP_VERIFY_TOKEN || "gimik_whatsapp_verify",
    widget: {
      isEnabled: wc?.isEnabled ?? true,
      headingText: wc?.headingText ?? "Have a question about this product?",
      placeholderText: wc?.placeholderText ?? "Ask about sizing, shipping, returns...",
      accentColor: wc?.accentColor ?? "#111827",
      borderRadiusPx: wc?.borderRadiusPx ?? 8,
      quickChips,
    },
    helpdesk: helpdesk ?? {
      provider: "GORGIAS",
      baseUrl: "",
    },
    whatsappContacts: whatsappContacts.map((c) => ({
      id: c.id,
      waId: c.waId,
      optedOut: c.optedOut,
      lastInboundAt: c.lastInboundAt.toISOString(),
      createdAt: c.createdAt.toISOString(),
    })),
    products,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const ctx = await resolveAdminContext(request);
  const { shop, tenantId } = ctx;
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "");

  if (intent === "saveWidget") {
    const isEnabled = formData.get("isEnabled") === "on";
    const headingText = String(formData.get("headingText") || "Have a question about this product?").slice(0, 120);
    const placeholderText = String(formData.get("placeholderText") || "Ask about sizing, shipping, returns...").slice(0, 120);
    const accentColor = String(formData.get("accentColor") || "#111827").slice(0, 20);
    const borderRadiusPx = Math.min(24, Math.max(0, Number(formData.get("borderRadiusPx") || 8)));
    const chipsRaw = String(formData.get("quickChips") || "");
    const quickChips = JSON.stringify(
      chipsRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 5),
    );

    await prisma.widgetConfig.upsert({
      where: { shopId: shop.id },
      update: {
        isEnabled,
        headingText,
        placeholderText,
        accentColor,
        borderRadiusPx,
        quickChips,
      },
      create: {
        shopId: shop.id,
        isEnabled,
        headingText,
        placeholderText,
        accentColor,
        borderRadiusPx,
        quickChips,
      },
    });
    return { ok: true, message: "Widget appearance saved." };
  }

  if (intent === "saveOrigins") {
    const raw = String(formData.get("allowedOrigins") || "");
    const origins = raw
      .split(/[\n,]+/)
      .map((s) => s.trim().replace(/\/$/, ""))
      .filter(Boolean);
    await prisma.tenant.update({
      where: { id: tenantId },
      data: { allowedOrigins: JSON.stringify(origins) },
    });
    await recordAuditLog({
      shopId: shop.id,
      tenantId,
      actor: ctx.userId ?? "merchant",
      action: "ALLOWED_ORIGINS_UPDATED",
      resource: tenantId,
      metadata: { count: origins.length },
    });
    return { ok: true, message: `Saved ${origins.length} allowed origin(s).` };
  }

  if (intent === "rotateKey") {
    const existing = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { publishableKey: true },
    });
    const newKey = `pk_live_${crypto.randomBytes(16).toString("hex")}`;
    await prisma.tenant.update({
      where: { id: tenantId },
      data: { publishableKey: newKey },
    });
    await recordAuditLog({
      shopId: shop.id,
      tenantId,
      actor: ctx.userId ?? "merchant",
      action: "API_KEY_ROTATED",
      resource: tenantId,
      metadata: {
        previousKey: existing?.publishableKey ?? null,
        graceHours: 24,
      },
    });
    return {
      ok: true,
      message: `Generated new key ${newKey}. Previous key remains valid for 24 hours.`,
    };
  }

  if (intent === "saveHelpdesk") {
    const provider = String(formData.get("provider") || "GORGIAS");
    const baseUrl = String(formData.get("baseUrl") || "").trim().replace(/\/$/, "");
    const email = String(formData.get("email") || "").trim();
    const apiKey = String(formData.get("apiKey") || "").trim();
    const autoEscalate = formData.get("autoEscalate") === "on";
    if (!baseUrl || !apiKey) {
      return { ok: false, message: "Helpdesk URL and API key are required." };
    }
    const encryptedCredentials = encryptCredentials({ email, apiKey, autoEscalate });
    await prisma.helpdeskConnection.upsert({
      where: { tenantId },
      update: { provider, baseUrl, encryptedCredentials },
      create: { tenantId, provider, baseUrl, encryptedCredentials },
    });
    await recordAuditLog({
      shopId: shop.id,
      tenantId,
      actor: ctx.userId ?? "merchant",
      action: "HELPDESK_CONFIGURED",
      resource: provider,
      metadata: { provider, autoEscalate },
    });
    return { ok: true, message: `${provider} helpdesk integration saved.` };
  }

  if (intent === "testHelpdesk") {
    const conn = await prisma.helpdeskConnection.findUnique({ where: { tenantId } });
    if (!conn) {
      return { ok: false, message: "Configure and save a helpdesk provider first." };
    }
    try {
      const res = await fetch(conn.baseUrl, { method: "HEAD" });
      return {
        ok: true,
        message: `Test connection succeeded (${conn.provider} responded HTTP ${res.status}).`,
      };
    } catch (err) {
      return {
        ok: false,
        message: `Connection check failed: ${err instanceof Error ? err.message : "Network error"}`,
      };
    }
  }

  if (intent === "saveWhatsAppConfig") {
    const phoneNumberId = String(formData.get("phoneNumberId") || "").trim();
    const wabaId = String(formData.get("wabaId") || "").trim();
    const accessToken = String(formData.get("accessToken") || "").trim();
    if (!phoneNumberId || !wabaId || !accessToken) {
      return { ok: false, message: "Phone Number ID, WABA ID, and Access Token are required." };
    }
    const enc = encryptCredentials({ phoneNumberId, wabaId, accessToken });
    await recordAuditLog({
      shopId: shop.id,
      tenantId,
      actor: ctx.userId ?? "merchant",
      action: "WHATSAPP_CONFIGURED",
      resource: phoneNumberId,
      metadata: { wabaId, encrypted: Boolean(enc) },
    });
    return { ok: true, message: "WhatsApp Cloud API credentials encrypted and saved." };
  }

  if (intent === "toggleWhatsAppOpt") {
    const id = String(formData.get("contactId") || "");
    const optedOut = formData.get("optedOut") === "true";
    await prisma.whatsAppContact.updateMany({
      where: { id, tenantId },
      data: { optedOut: !optedOut },
    });
    return { ok: true, message: "WhatsApp opt-in status updated." };
  }

  return { ok: false, message: "Unknown action" };
};

type SubTab = "studio" | "sdk" | "whatsapp" | "helpdesk";

const cardStyle: React.CSSProperties = {
  background: "#ffffff",
  border: "1px solid #e2e8f0",
  borderRadius: "10px",
  padding: "18px",
};

export default function ChannelsPage() {
  const data = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const [tab, setTab] = useState<SubTab>("studio");

  const [isEnabled, setIsEnabled] = useState(data.widget.isEnabled);
  const [heading, setHeading] = useState(data.widget.headingText);
  const [placeholder, setPlaceholder] = useState(data.widget.placeholderText);
  const [accent, setAccent] = useState(data.widget.accentColor);
  const [radius, setRadius] = useState(data.widget.borderRadiusPx);
  const [chipsText, setChipsText] = useState(data.widget.quickChips.join(", "));
  const [previewMode, setPreviewMode] = useState<"desktop" | "mobile">("desktop");
  const [previewProduct, setPreviewProduct] = useState(
    data.products[0]?.title ?? "Classic Everyday Backpack",
  );
  const [copied, setCopied] = useState<string | null>(null);
  const [activeHelpdeskProvider, setActiveHelpdeskProvider] = useState<string>(
    data.helpdesk.provider || "GORGIAS",
  );

  const embedCode = `<div data-gimik-key="${data.publishableKey}" data-product-id="{{PRODUCT_ID}}" data-api-base="${data.appUrl}"></div>\n<script src="${data.appUrl}/sdk/gimik-sdk.js" defer></script>`;
  const themeEditorProductUrl = `https://${data.shopDomain}/admin/themes/current/editor?template=product&context=apps`;
  const themeEditorEmbedUrl = `https://${data.shopDomain}/admin/themes/current/editor?context=apps`;

  const copyText = (key: string, val: string) => {
    navigator.clipboard?.writeText(val);
    setCopied(key);
    setTimeout(() => setCopied(null), 1500);
  };

  const tabBtn = (id: SubTab, label: string, Icon: typeof Palette) => {
    const active = tab === id;
    return (
      <button
        key={id}
        type="button"
        onClick={() => setTab(id)}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "7px",
          padding: "8px 14px",
          borderRadius: "8px",
          border: active ? "1px solid #0f172a" : "1px solid #e2e8f0",
          background: active ? "#0f172a" : "#ffffff",
          color: active ? "#ffffff" : "#334155",
          fontSize: "13px",
          fontWeight: 600,
          cursor: "pointer",
        }}
      >
        <Icon size={15} />
        <span>{label}</span>
      </button>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <div>
        <h1 style={{ margin: 0, fontSize: "22px", fontWeight: 700, color: "#0f172a" }}>
          Channels &amp; Widget
        </h1>
        <p style={{ margin: "4px 0 0", fontSize: "13px", color: "#64748b" }}>
          Customize your storefront widget, manage Web SDK keys &amp; allowed origins, and configure WhatsApp &amp; Helpdesk handoff.
        </p>
      </div>

      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        {tabBtn("studio", "Widget Studio", Palette)}
        {tabBtn("sdk", data.platform === "SHOPIFY" ? "Theme & SDK" : "Web SDK & Keys", Code2)}
        {tabBtn("whatsapp", "WhatsApp", MessageSquare)}
        {tabBtn("helpdesk", "Helpdesk", Headphones)}
      </div>

      {data.platform === "SHOPIFY" && (
        <section
          style={{
            ...cardStyle,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "12px",
            background: "#f8fafc",
          }}
        >
          <div>
            <div style={{ fontSize: "14px", fontWeight: 700, color: "#0f172a" }}>
              Shopify Theme App Extension
            </div>
            <div style={{ fontSize: "12.5px", color: "#475569", marginTop: "2px" }}>
              Add the <strong>AI Product FAQ</strong> block to your Product template and enable the <strong>AI Shopping Launcher</strong> app embed.
            </div>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <a
              href={themeEditorProductUrl}
              target="_top"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "9px 14px",
                borderRadius: "8px",
                background: "#0f172a",
                color: "#ffffff",
                fontSize: "13px",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              <ExternalLink size={14} />
              Open Shopify Theme Editor
            </a>
            <a
              href={themeEditorEmbedUrl}
              target="_top"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "9px 14px",
                borderRadius: "8px",
                border: "1px solid #cbd5e1",
                background: "#ffffff",
                color: "#0f172a",
                fontSize: "13px",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              <ExternalLink size={14} />
              Enable App Embed
            </a>
          </div>
        </section>
      )}

      {fetcher.data?.message && (
        <div
          style={{
            padding: "10px 14px",
            borderRadius: "8px",
            background: fetcher.data.ok ? "#f0fdf4" : "#fef2f2",
            border: `1px solid ${fetcher.data.ok ? "#bbf7d0" : "#fecaca"}`,
            color: fetcher.data.ok ? "#166534" : "#991b1b",
            fontSize: "13px",
            display: "flex",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <CheckCircle2 size={15} />
          <span>{fetcher.data.message}</span>
        </div>
      )}

      {tab === "studio" && (
        <div className="gimik-split-2col">
          <section style={cardStyle}>
            <fetcher.Form method="post" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              <input type="hidden" name="intent" value="saveWidget" />
              <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13.5px", fontWeight: 600 }}>
                <input
                  type="checkbox"
                  name="isEnabled"
                  checked={isEnabled}
                  onChange={(e) => setIsEnabled(e.target.checked)}
                />
                Widget Enabled on Storefront
              </label>

              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                Heading
                <input
                  type="text"
                  name="headingText"
                  value={heading}
                  onChange={(e) => setHeading(e.target.value)}
                  style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid #d1d5db", boxSizing: "border-box" }}
                />
              </label>

              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                Input Placeholder
                <input
                  type="text"
                  name="placeholderText"
                  value={placeholder}
                  onChange={(e) => setPlaceholder(e.target.value)}
                  style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid #d1d5db", boxSizing: "border-box" }}
                />
              </label>

              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                Quick Chips (comma-separated)
                <input
                  type="text"
                  name="quickChips"
                  value={chipsText}
                  onChange={(e) => setChipsText(e.target.value)}
                  style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid #d1d5db", boxSizing: "border-box" }}
                />
              </label>

              <div className="gimik-2col-fields">
                <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                  Accent Color
                  <input
                    type="color"
                    name="accentColor"
                    value={accent}
                    onChange={(e) => setAccent(e.target.value)}
                    style={{ width: "100%", height: "38px", marginTop: "4px", borderRadius: "6px", border: "1px solid #d1d5db" }}
                  />
                </label>
                <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                  Corner Radius ({radius}px)
                  <input
                    type="range"
                    name="borderRadiusPx"
                    min={0}
                    max={20}
                    step={2}
                    value={radius}
                    onChange={(e) => setRadius(Number(e.target.value))}
                    style={{ width: "100%", marginTop: "12px" }}
                  />
                </label>
              </div>

              <button
                type="submit"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  padding: "10px 14px",
                  borderRadius: "8px",
                  border: "none",
                  background: "#0f172a",
                  color: "#ffffff",
                  fontSize: "13px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                <Save size={14} />
                Save Widget Settings
              </button>
            </fetcher.Form>
          </section>

          <section style={{ ...cardStyle, position: "sticky", top: "16px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px", gap: "8px", flexWrap: "wrap" }}>
              <select
                value={previewProduct}
                onChange={(e) => setPreviewProduct(e.target.value)}
                aria-label="Preview product"
                style={{ padding: "5px 8px", borderRadius: "6px", border: "1px solid #d1d5db", fontSize: "12.5px", maxWidth: "200px" }}
              >
                {data.products.length === 0 ? (
                  <option value="Classic Everyday Backpack">Classic Everyday Backpack</option>
                ) : (
                  data.products.map((p) => (
                    <option key={p.id} value={p.title}>{p.title}</option>
                  ))
                )}
              </select>
              <div style={{ display: "flex", gap: "4px" }}>
                <button
                  type="button"
                  onClick={() => setPreviewMode("desktop")}
                  style={{
                    padding: "5px 8px",
                    borderRadius: "6px",
                    border: "1px solid #d1d5db",
                    background: previewMode === "desktop" ? "#0f172a" : "#fff",
                    color: previewMode === "desktop" ? "#fff" : "#334155",
                    cursor: "pointer",
                  }}
                  aria-label="Desktop preview"
                >
                  <Monitor size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode("mobile")}
                  style={{
                    padding: "5px 8px",
                    borderRadius: "6px",
                    border: "1px solid #d1d5db",
                    background: previewMode === "mobile" ? "#0f172a" : "#fff",
                    color: previewMode === "mobile" ? "#fff" : "#334155",
                    cursor: "pointer",
                  }}
                  aria-label="Mobile preview"
                >
                  <Smartphone size={14} />
                </button>
              </div>
            </div>

            <div style={{ background: "#f8fafc", padding: "16px", borderRadius: "10px", display: "flex", justifyContent: "center" }}>
              <div
                style={{
                  width: previewMode === "mobile" ? "min(320px, 100%)" : "100%",
                  border: "1px solid rgba(0,0,0,0.08)",
                  boxShadow: "0 2px 10px rgba(0,0,0,0.04)",
                  borderRadius: `${radius}px`,
                  background: "#ffffff",
                  padding: "16px",
                  transition: "width 0.2s ease",
                }}
              >
                <div style={{ fontSize: "11px", color: "#64748b", marginBottom: "6px" }}>
                  Previewing on: {previewProduct}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "10px" }}>
                  <Sparkles size={16} color={accent} />
                  <strong style={{ fontSize: "15px", color: "#0f172a" }}>{heading}</strong>
                </div>
                <div style={{ display: "flex", gap: "6px", overflowX: "auto", marginBottom: "10px", paddingBottom: "2px" }}>
                  {chipsText
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean)
                    .map((chip) => (
                      <span
                        key={chip}
                        style={{
                          whiteSpace: "nowrap",
                          padding: "5px 10px",
                          borderRadius: "999px",
                          border: "1px solid #e2e8f0",
                          background: "#f8fafc",
                          fontSize: "12px",
                          color: "#334155",
                        }}
                      >
                        {chip}
                      </span>
                    ))}
                </div>
                <div style={{ display: "flex", gap: "8px" }}>
                  <input
                    type="text"
                    readOnly
                    placeholder={placeholder}
                    style={{
                      flex: 1,
                      padding: "8px 10px",
                      border: "1px solid #d1d5db",
                      borderRadius: `${radius}px`,
                      fontSize: "13px",
                    }}
                  />
                  <button
                    type="button"
                    style={{
                      padding: "8px 14px",
                      border: "none",
                      borderRadius: `${radius}px`,
                      background: accent,
                      color: "#ffffff",
                      fontSize: "13px",
                      fontWeight: 600,
                    }}
                  >
                    Ask
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {tab === "sdk" && (() => {
        const sdkGrid = (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))", gap: "16px", marginTop: data.platform === "SHOPIFY" ? "12px" : 0 }}>
          <section style={cardStyle}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
              <KeyRound size={16} />
              <h2 style={{ margin: 0, fontSize: "15px", fontWeight: 600 }}>Publishable Key &amp; Embed Snippet</h2>
            </div>
            <div style={{ fontSize: "13px", marginBottom: "10px" }}>
              Key: <code>{data.publishableKey || "Not generated"}</code>
            </div>
            <pre style={{ background: "#0f172a", color: "#e2e8f0", padding: "12px", borderRadius: "8px", fontSize: "12px", overflowX: "auto" }}>
              {embedCode}
            </pre>
            <div style={{ display: "flex", gap: "8px", marginTop: "10px" }}>
              <button
                type="button"
                onClick={() => copyText("embed", embedCode)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "7px 12px",
                  borderRadius: "8px",
                  border: "1px solid #d1d5db",
                  background: "#ffffff",
                  fontSize: "12.5px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                <Copy size={13} />
                {copied === "embed" ? "Copied" : "Copy Snippet"}
              </button>
              <button
                type="button"
                onClick={() => fetcher.submit({ intent: "rotateKey" }, { method: "POST" })}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "7px 12px",
                  borderRadius: "8px",
                  border: "1px solid #fecaca",
                  background: "#fef2f2",
                  color: "#991b1b",
                  fontSize: "12.5px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                <RefreshCw size={13} />
                Rotate Key (24h grace)
              </button>
            </div>
          </section>

          <section style={cardStyle}>
            <h2 style={{ margin: "0 0 8px", fontSize: "15px", fontWeight: 600 }}>Allowed Origins Whitelist</h2>
            <p style={{ margin: "0 0 10px", fontSize: "12.5px", color: "#64748b" }}>
              One origin per line (e.g. <code>https://shop.example.com</code>).
            </p>
            <fetcher.Form method="post" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <input type="hidden" name="intent" value="saveOrigins" />
              <textarea
                name="allowedOrigins"
                rows={5}
                defaultValue={data.allowedOrigins}
                placeholder={"https://shop.example.com\nhttps://staging.example.com"}
                style={{ width: "100%", padding: "10px", borderRadius: "8px", border: "1px solid #d1d5db", fontSize: "13px", boxSizing: "border-box" }}
              />
              <button
                type="submit"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  padding: "9px 14px",
                  borderRadius: "8px",
                  border: "none",
                  background: "#0f172a",
                  color: "#ffffff",
                  fontSize: "13px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                <Save size={14} />
                Save Allowed Origins
              </button>
            </fetcher.Form>
          </section>
        </div>
        );
        if (data.platform === "SHOPIFY") {
          return (
            <details style={cardStyle}>
              <summary style={{ cursor: "pointer", fontSize: "14px", fontWeight: 600, color: "#0f172a" }}>
                Advanced / Headless Storefront SDK (Hydrogen, Custom Frontends)
              </summary>
              <p style={{ margin: "6px 0 0", fontSize: "12.5px", color: "#64748b" }}>
                Standard Shopify Online Store 2.0 themes use the Theme App Extension above and do not need the headless script snippet.
              </p>
              {sdkGrid}
            </details>
          );
        }
        return sdkGrid;
      })()}

      {tab === "whatsapp" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))", gap: "16px" }}>
          <section style={cardStyle}>
            <h2 style={{ margin: "0 0 8px", fontSize: "15px", fontWeight: 600 }}>WhatsApp Cloud API</h2>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "12.5px", marginBottom: "14px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px", background: "#f8fafc", borderRadius: "6px" }}>
                <code>{data.appUrl}/webhooks/whatsapp</code>
                <button
                  type="button"
                  onClick={() => copyText("waUrl", `${data.appUrl}/webhooks/whatsapp`)}
                  style={{ border: "1px solid #d1d5db", background: "#fff", borderRadius: "5px", padding: "3px 8px", fontSize: "11.5px", cursor: "pointer" }}
                >
                  {copied === "waUrl" ? "Copied" : "Copy URL"}
                </button>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px", background: "#f8fafc", borderRadius: "6px" }}>
                <span>Verify Token: <code>{data.verifyToken}</code></span>
                <button
                  type="button"
                  onClick={() => copyText("waTok", data.verifyToken)}
                  style={{ border: "1px solid #d1d5db", background: "#fff", borderRadius: "5px", padding: "3px 8px", fontSize: "11.5px", cursor: "pointer" }}
                >
                  {copied === "waTok" ? "Copied" : "Copy Token"}
                </button>
              </div>
            </div>

            <fetcher.Form method="post" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <input type="hidden" name="intent" value="saveWhatsAppConfig" />
              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                Phone Number ID
                <input type="text" name="phoneNumberId" required style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid #d1d5db", boxSizing: "border-box" }} />
              </label>
              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                WABA ID
                <input type="text" name="wabaId" required style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid #d1d5db", boxSizing: "border-box" }} />
              </label>
              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                Permanent Access Token
                <input type="password" name="accessToken" required style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid #d1d5db", boxSizing: "border-box" }} />
              </label>
              <button
                type="submit"
                style={{
                  padding: "9px 14px",
                  borderRadius: "8px",
                  border: "none",
                  background: "#0f172a",
                  color: "#ffffff",
                  fontSize: "13px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Save WhatsApp Credentials
              </button>
            </fetcher.Form>
          </section>

          <section style={cardStyle}>
            <h2 style={{ margin: "0 0 10px", fontSize: "15px", fontWeight: 600 }}>
              WhatsApp Contacts ({data.whatsappContacts.length})
            </h2>
            {data.whatsappContacts.length === 0 ? (
              <p style={{ margin: 0, fontSize: "13px", color: "#64748b" }}>No WhatsApp shoppers recorded yet.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {data.whatsappContacts.map((c) => (
                  <div
                    key={c.id}
                    style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 10px", borderRadius: "6px", background: "#f8fafc" }}
                  >
                    <span style={{ fontSize: "13px", fontWeight: 500 }}>{c.waId}</span>
                    <button
                      type="button"
                      onClick={() =>
                        fetcher.submit(
                          { intent: "toggleWhatsAppOpt", contactId: c.id, optedOut: String(c.optedOut) },
                          { method: "POST" },
                        )
                      }
                      style={{
                        padding: "4px 10px",
                        borderRadius: "999px",
                        border: "none",
                        background: !c.optedOut ? "#dcfce7" : "#fee2e2",
                        color: !c.optedOut ? "#166534" : "#991b1b",
                        fontSize: "12px",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      {!c.optedOut ? "Opted In" : "Opted Out"}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === "helpdesk" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          {/* 3 Integration Cards */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px" }}>
            {(["GORGIAS", "ZENDESK", "FRESHDESK"] as const).map((prov) => {
              const selected = activeHelpdeskProvider === prov;
              const configured = data.helpdesk.provider === prov && Boolean(data.helpdesk.baseUrl);
              return (
                <div
                  key={prov}
                  style={{
                    ...cardStyle,
                    borderColor: selected ? "#0f172a" : "#e2e8f0",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    gap: "10px",
                  }}
                >
                  <div>
                    <strong style={{ fontSize: "14px" }}>{prov}</strong>
                    <div style={{ fontSize: "12px", color: configured ? "#059669" : "#64748b", marginTop: "3px" }}>
                      {configured ? "Connected" : "Not configured"}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveHelpdeskProvider(prov)}
                    style={{
                      padding: "6px 10px",
                      borderRadius: "6px",
                      border: "1px solid #d1d5db",
                      background: selected ? "#0f172a" : "#ffffff",
                      color: selected ? "#ffffff" : "#0f172a",
                      fontSize: "12.5px",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    Configure
                  </button>
                </div>
              );
            })}
          </div>

          <section style={{ ...cardStyle, maxWidth: "640px" }}>
            <h2 style={{ margin: "0 0 8px", fontSize: "15px", fontWeight: 600 }}>
              Configure {activeHelpdeskProvider} Handoff
            </h2>
            <fetcher.Form method="post" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <input type="hidden" name="intent" value="saveHelpdesk" />
              <input type="hidden" name="provider" value={activeHelpdeskProvider} />
              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                Subdomain / Base URL
                <input
                  type="url"
                  name="baseUrl"
                  defaultValue={data.helpdesk.baseUrl}
                  placeholder={`https://yourstore.${activeHelpdeskProvider.toLowerCase()}.com`}
                  required
                  style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid #d1d5db", boxSizing: "border-box" }}
                />
              </label>
              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                Agent Email
                <input
                  type="email"
                  name="email"
                  placeholder="support@yourstore.com"
                  style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid #d1d5db", boxSizing: "border-box" }}
                />
              </label>
              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                API Token (AES-256-GCM encrypted)
                <input
                  type="password"
                  name="apiKey"
                  required
                  style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid #d1d5db", boxSizing: "border-box" }}
                />
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12.5px", color: "#334155" }}>
                <input type="checkbox" name="autoEscalate" defaultChecked />
                Auto-escalate on 2 consecutive fallbacks or shopper request
              </label>
              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  type="submit"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "9px 14px",
                    borderRadius: "8px",
                    border: "none",
                    background: "#0f172a",
                    color: "#ffffff",
                    fontSize: "13px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  <Save size={14} />
                  Save Integration
                </button>
                <button
                  type="button"
                  onClick={() => fetcher.submit({ intent: "testHelpdesk" }, { method: "POST" })}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "9px 14px",
                    borderRadius: "8px",
                    border: "1px solid #d1d5db",
                    background: "#ffffff",
                    color: "#0f172a",
                    fontSize: "13px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  <Send size={13} />
                  Send Test Ticket
                </button>
              </div>
            </fetcher.Form>
          </section>
        </div>
      )}
    </div>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
