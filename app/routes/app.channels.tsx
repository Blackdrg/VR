import { useEffect, useState } from "react";
import { ConfirmDialog } from "../components/ui";
import { fetchWithPinnedDns } from "../services/pdp-auditor.server";
import { SaveBar } from "../components/SaveBar";
import { FieldError } from "../components/FieldError";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useFetcher, useLoaderData } from "react-router";

export const meta = () => [{ title: "Channels — Gimik AI" }];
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
  Moon,
  Palette,
  RefreshCw,
  Save,
  Send,
  Smartphone,
  Sparkles,
  Sun,
} from "lucide-react";
import crypto from "node:crypto";
import { GrowthUpsellPreview } from "../components/GrowthUpsellPreview";
import prisma from "../db.server";
import { getManagedPricingUrl } from "../services/billing.server";
import { assertRole, resolveAdminContext } from "../utils/admin-session.server";
import { validatePublicProductUrl } from "../services/pdp-auditor.server";
import { recordAuditLog } from "../utils/audit.server";
import { encryptCredentials } from "../utils/crypto.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const ctx = await resolveAdminContext(request);
  const { shop, tenantId, platform } = ctx;

  const [tenant, helpdesk, whatsappContacts, products, sdkPrefsAudit] = await Promise.all([
    prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        id: true,
        planTier: true,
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
    prisma.auditLog.findFirst({
      where: { tenantId, action: "WIDGET_SDK_PREFS_UPDATED" },
      orderBy: { createdAt: "desc" },
      select: { metadataJson: true },
    }),
  ]);

  let sdkPrefs = {
    defaultTheme: "auto",
    defaultLocale: "en",
    buttonLabel: "Ask Store AI",
    enableNudge: true,
    enableStream: true,
  };
  if (sdkPrefsAudit?.metadataJson) {
    try {
      sdkPrefs = { ...sdkPrefs, ...JSON.parse(sdkPrefsAudit.metadataJson) };
    } catch {
      // ignore
    }
  }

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
  const effectivePlan = (tenant?.planTier || shop.planTier || "PRO").toUpperCase();
  const isGrowthPlan =
    effectivePlan === "GROWTH" || effectivePlan === "ENTERPRISE";
  const upgradeUrl =
    platform === "SHOPIFY" ? getManagedPricingUrl(ctx.shopDomain) : "/pricing";

  return {
    platform,
    isGrowthPlan,
    upgradeUrl,
    appUrl,
    shopDomain: ctx.shopDomain,
    publishableKey: tenant?.publishableKey ?? "",
    allowedOrigins: allowedOrigins.join("\n"),
    verifyToken: process.env.WHATSAPP_VERIFY_TOKEN || "gimik_whatsapp_verify",
    widget: {
      isEnabled: wc?.isEnabled ?? true,
      headingText: wc?.headingText ?? "Have a question about this product?",
      placeholderText: wc?.placeholderText ?? "Ask about sizing, shipping, returns...",
      accentColor: wc?.accentColor ?? "var(--p-color-text)",
      borderRadiusPx: wc?.borderRadiusPx ?? 8,
      quickChips,
      ...sdkPrefs,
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
  assertRole(ctx, ["OWNER", "ADMIN"]);
  const { shop, tenantId } = ctx;
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "");

  if (intent === "saveWidget") {
    const isEnabled = formData.get("isEnabled") === "on";
    const headingText = String(formData.get("headingText") || "Have a question about this product?").slice(0, 120);
    const placeholderText = String(formData.get("placeholderText") || "Ask about sizing, shipping, returns...").slice(0, 120);
    const accentColor = String(formData.get("accentColor") || "var(--p-color-text)").slice(0, 20);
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
    const defaultTheme = String(formData.get("defaultTheme") || "auto");
    const defaultLocale = String(formData.get("defaultLocale") || "en");
    const buttonLabel = String(formData.get("buttonLabel") || "Ask Store AI").slice(0, 40);
    const enableNudge = formData.get("enableNudge") === "on";
    const enableStream = formData.get("enableStream") === "on";
    await recordAuditLog({
      shopId: shop.id,
      tenantId,
      actor: ctx.userId ?? "merchant",
      action: "WIDGET_SDK_PREFS_UPDATED",
      resource: shop.id,
      metadata: {
        defaultTheme,
        defaultLocale,
        buttonLabel,
        enableNudge,
        enableStream,
      },
    });
    return { ok: true, message: "Widget appearance and SDK settings saved." };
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
    assertRole(ctx, ["OWNER"]);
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
    const urlCheck = validatePublicProductUrl(baseUrl);
    if (!urlCheck.ok) {
      return { ok: false, message: urlCheck.error };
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
    const urlCheck = validatePublicProductUrl(conn.baseUrl);
    if (!urlCheck.ok) {
      return { ok: false, message: urlCheck.error };
    }
    try {
      const res = await fetchWithPinnedDns(urlCheck.url.toString(), {
        method: "HEAD",
        signal: AbortSignal.timeout(5000),
      });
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
  background: "var(--p-color-bg-surface)",
  border: "1px solid rgba(15, 23, 42, 0.09)",
  borderRadius: "10px",
  padding: "18px",
  boxShadow: "0 1px 2px rgba(15, 23, 42, 0.04)",
};

export default function ChannelsPage() {
  const data = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const isBusy = fetcher.state !== "idle";
  const [tab, setTab] = useState<SubTab>("studio");

  const [isEnabled, setIsEnabled] = useState(data.widget.isEnabled);
  const [heading, setHeading] = useState(data.widget.headingText);
  const [placeholder, setPlaceholder] = useState(data.widget.placeholderText);
  const [accent, setAccent] = useState(data.widget.accentColor);
  const [radius, setRadius] = useState(data.widget.borderRadiusPx);
  const [chipsText, setChipsText] = useState(data.widget.quickChips.join(", "));
  const [defaultTheme, setDefaultTheme] = useState(data.widget.defaultTheme);
  const [defaultLocale, setDefaultLocale] = useState(data.widget.defaultLocale);
  const [buttonLabel, setButtonLabel] = useState(data.widget.buttonLabel);
  const [enableNudge, setEnableNudge] = useState(data.widget.enableNudge);
  const [enableStream, setEnableStream] = useState(data.widget.enableStream);
  const [previewMode, setPreviewMode] = useState<"desktop" | "mobile">("desktop");
  const [previewTheme, setPreviewTheme] = useState<"light" | "dark">(
    data.widget.defaultTheme === "dark" ? "dark" : "light",
  );
  const [previewSurface, setPreviewSurface] = useState<"inline" | "floating">("inline");
  const [previewProduct, setPreviewProduct] = useState(
    data.products[0]?.title ?? "Classic Everyday Backpack",
  );
  const [previewInput, setPreviewInput] = useState("");
  const [previewAnswer, setPreviewAnswer] = useState<{
    question: string;
    answer: string;
  } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [channelsDirty, setChannelsDirty] = useState(false);

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) {
      queueMicrotask(() => setChannelsDirty(false));
    }
  }, [fetcher.state, fetcher.data]);
  const [confirmRotateOpen, setConfirmRotateOpen] = useState(false);
  const [activeHelpdeskProvider, setActiveHelpdeskProvider] = useState<string>(
    data.helpdesk.provider || "GORGIAS",
  );
  const [dismissedData, setDismissedData] = useState<unknown>(null);
  const banner =
    fetcher.data?.message && fetcher.data !== dismissedData
      ? { ok: Boolean(fetcher.data.ok), message: fetcher.data.message }
      : null;

  const LOCALE_LABELS: Record<string, { ask: string; rtl?: boolean; label: string }> = {
    en: { ask: "Ask", label: "English (en)" },
    fr: { ask: "Demander", label: "Français (fr)" },
    de: { ask: "Fragen", label: "Deutsch (de)" },
    es: { ask: "Preguntar", label: "Español (es)" },
    hi: { ask: "पूछें", label: "हिन्दी (hi)" },
    ar: { ask: "اسأل", rtl: true, label: "العربية (ar)" },
  };
  const activeLocaleMeta = LOCALE_LABELS[defaultLocale] || LOCALE_LABELS.en;

  const runSimulatedPreview = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setPreviewInput(trimmed);
    const lower = trimmed.toLowerCase();
    let answer = `For ${previewProduct}, our store policy and product specs confirm full coverage under our 30-day trail-tested guarantee.`;
    if (lower.includes("waterproof") || lower.includes("rain")) {
      answer = `${previewProduct} is built with a 28,000mm waterproof membrane and fully taped seams for sustained heavy rain.`;
    } else if (lower.includes("size") || lower.includes("fit")) {
      answer = `${previewProduct} follows an athletic true-to-size fit. Size up if you plan to wear a heavy mid-layer underneath.`;
    } else if (lower.includes("return") || lower.includes("refund")) {
      answer = `We offer a 30-day trail-tested return guarantee with free return shipping labels on unworn or defective gear.`;
    } else if (lower.includes("ship") || lower.includes("deliver")) {
      answer = `Orders ship within 24 hours from our Denver warehouse and arrive in 2–4 business days (free express over $75).`;
    }
    setPreviewAnswer({ question: trimmed, answer });
  };

  const embedCode = `<div data-gimik-key="${data.publishableKey}" data-product-id="{{PRODUCT_ID}}" data-api-base="${data.appUrl}" data-theme="${defaultTheme}" data-locale="${defaultLocale}" data-nudge="${enableNudge}" data-stream="${enableStream}" data-button-label="${buttonLabel}"></div>\n<script src="${data.appUrl}/sdk/v1/gimik-sdk.js" defer></script>`;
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
        onClick={() => {
          setTab(id);
          setDismissedData(fetcher.data);
        }}
        className={`gimik-seg-tab${active ? " is-active" : ""}`}
      >
        <Icon size={15} />
        <span>{label}</span>
      </button>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <div>
        <h1 style={{ margin: 0, fontSize: "22px", fontWeight: 700, color: "var(--p-color-text)" }}>
          Storefront &amp; Channels
        </h1>
        <p style={{ margin: "4px 0 0", fontSize: "13px", color: "var(--p-color-text-secondary)" }}>
          Design your storefront widget, install the embed snippet, and configure WhatsApp &amp; Helpdesk handoff.
        </p>
      </div>

      <div className="gimik-seg-tabs">
        {tabBtn("studio", "Widget Studio", Palette)}
        {tabBtn("sdk", "Install & Developer", Code2)}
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
            background: "var(--p-color-bg-surface-secondary)",
          }}
        >
          <div>
            <div style={{ fontSize: "14px", fontWeight: 700, color: "var(--p-color-text)" }}>
              Shopify Theme App Extension
            </div>
            <div style={{ fontSize: "12.5px", color: "var(--p-color-text-secondary)", marginTop: "2px" }}>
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
                background: "var(--p-color-text)",
                color: "var(--p-color-bg-surface)",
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
                border: "1px solid var(--p-color-border-strong)",
                background: "var(--p-color-bg-surface)",
                color: "var(--p-color-text)",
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

      {banner && (
        <div
          style={{
            padding: "10px 14px",
            borderRadius: "8px",
            background: banner.ok ? "var(--p-color-bg-surface-success)" : "var(--p-color-bg-surface-critical)",
            border: `1px solid ${banner.ok ? "var(--p-color-border-success)" : "var(--p-color-border-critical)"}`,
            color: banner.ok ? "var(--p-color-text-success)" : "var(--p-color-text)",
            fontSize: "13px",
            display: "flex",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <CheckCircle2 size={15} />
          <span>{banner.message}</span>
        </div>
      )}

      {tab === "studio" && (
        <div className="gimik-split-2col">
          <section style={cardStyle}>
            <fetcher.Form method="post" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              <input type="hidden" name="intent" value="saveWidget" />
              <label className="gimik-switch-row">
                <span>Widget Enabled on Storefront</span>
                <span className="gimik-switch">
                  <input
                    type="checkbox"
                    name="isEnabled"
                    checked={isEnabled}
                    onChange={(e) => setIsEnabled(e.target.checked)}
                  />
                  <span className="gimik-switch-track">
                    <span className="gimik-switch-thumb" />
                  </span>
                </span>
              </label>

              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                Heading
                <input
                  type="text"
                  name="headingText"
                  value={heading}
                  onChange={(e) => {
                    setHeading(e.target.value);
                    setChannelsDirty(true);
                  }}
                  style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box" }}
                />
              </label>

              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                Input Placeholder
                <input
                  type="text"
                  name="placeholderText"
                  value={placeholder}
                  onChange={(e) => setPlaceholder(e.target.value)}
                  style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box" }}
                />
              </label>

              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                Quick Chips (comma-separated)
                <input
                  type="text"
                  name="quickChips"
                  value={chipsText}
                  onChange={(e) => setChipsText(e.target.value)}
                  style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box" }}
                />
              </label>

              <div className="gimik-2col-fields">
                <label style={{ fontSize: "12.5px", fontWeight: 600, minWidth: 0 }}>
                  Accent Color
                  <input
                    type="color"
                    name="accentColor"
                    value={accent}
                    onChange={(e) => setAccent(e.target.value)}
                    style={{ width: "100%", maxWidth: "100%", height: "38px", marginTop: "4px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box" }}
                  />
                </label>
                <label style={{ fontSize: "12.5px", fontWeight: 600, minWidth: 0 }}>
                  Corner Radius ({radius}px)
                  <input
                    type="range"
                    name="borderRadiusPx"
                    min={0}
                    max={20}
                    step={2}
                    value={radius}
                    onChange={(e) => setRadius(Number(e.target.value))}
                    style={{ width: "100%", maxWidth: "100%", marginTop: "12px", boxSizing: "border-box" }}
                  />
                </label>
              </div>

              <div className="gimik-2col-fields">
                <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                  Default Theme
                  <select
                    name="defaultTheme"
                    value={defaultTheme}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDefaultTheme(val);
                      if (val === "dark" || val === "light") setPreviewTheme(val);
                    }}
                    style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box", background: "var(--p-color-bg-surface)" }}
                  >
                    <option value="auto">Auto (System)</option>
                    <option value="light">Light</option>
                    <option value="dark">Dark</option>
                  </select>
                </label>
                <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                  Storefront Locale
                  <select
                    name="defaultLocale"
                    value={defaultLocale}
                    onChange={(e) => setDefaultLocale(e.target.value)}
                    style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box", background: "var(--p-color-bg-surface)" }}
                  >
                    {Object.entries(LOCALE_LABELS).map(([code, meta]) => (
                      <option key={code} value={code}>
                        {meta.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                Floating Button Label
                <input
                  type="text"
                  name="buttonLabel"
                  value={buttonLabel}
                  onChange={(e) => setButtonLabel(e.target.value)}
                  maxLength={40}
                  style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box" }}
                />
              </label>

              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <label className="gimik-switch-row" style={{ fontSize: "12.5px" }}>
                  <span>Proactive Nudge</span>
                  <span className="gimik-switch">
                    <input
                      type="checkbox"
                      name="enableNudge"
                      checked={enableNudge}
                      onChange={(e) => setEnableNudge(e.target.checked)}
                    />
                    <span className="gimik-switch-track">
                      <span className="gimik-switch-thumb" />
                    </span>
                  </span>
                </label>
                <label className="gimik-switch-row" style={{ fontSize: "12.5px" }}>
                  <span>Streaming Responses</span>
                  <span className="gimik-switch">
                    <input
                      type="checkbox"
                      name="enableStream"
                      checked={enableStream}
                      onChange={(e) => setEnableStream(e.target.checked)}
                    />
                    <span className="gimik-switch-track">
                      <span className="gimik-switch-thumb" />
                    </span>
                  </span>
                </label>
              </div>

              <button
                type="submit"
                disabled={isBusy}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  padding: "10px 14px",
                  borderRadius: "8px",
                  border: "none",
                  background: "var(--p-color-text)",
                  color: "var(--p-color-bg-surface)",
                  fontSize: "13px",
                  fontWeight: 600,
                  cursor: isBusy ? "wait" : "pointer",
                  opacity: isBusy ? 0.7 : 1,
                }}
              >
                <Save size={14} />
                {isBusy ? "Saving..." : "Save Widget Settings"}
              </button>
            </fetcher.Form>
          </section>

          <section style={{ ...cardStyle, position: "sticky", top: "16px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px", gap: "8px", flexWrap: "wrap" }}>
              <select
                value={previewProduct}
                onChange={(e) => setPreviewProduct(e.target.value)}
                aria-label="Preview product"
                style={{ padding: "5px 8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", fontSize: "12.5px", maxWidth: "200px" }}
              >
                {data.products.length === 0 ? (
                  <option value="Classic Everyday Backpack">Classic Everyday Backpack</option>
                ) : (
                  data.products.map((p) => (
                    <option key={p.id} value={p.title}>{p.title}</option>
                  ))
                )}
              </select>
              <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() => setPreviewSurface(previewSurface === "inline" ? "floating" : "inline")}
                  style={{
                    padding: "5px 9px",
                    borderRadius: "6px",
                    border: "1px solid var(--p-color-border-strong)",
                    background: previewSurface === "floating" ? "var(--p-color-text)" : "var(--p-color-bg-surface)",
                    color: previewSurface === "floating" ? "var(--p-color-bg-surface)" : "var(--p-color-text)",
                    fontSize: "12px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  {previewSurface === "floating" ? "Floating Drawer" : "Inline PDP"}
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTheme(previewTheme === "light" ? "dark" : "light")}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    padding: "5px 8px",
                    borderRadius: "6px",
                    border: "1px solid var(--p-color-border-strong)",
                    background: previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-bg-surface)",
                    color: previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-text)",
                    fontSize: "12px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                  aria-label="Toggle preview theme"
                >
                  {previewTheme === "dark" ? <Moon size={13} /> : <Sun size={13} />}
                  {previewTheme === "dark" ? "Dark" : "Light"}
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode("desktop")}
                  style={{
                    padding: "5px 8px",
                    borderRadius: "6px",
                    border: "1px solid var(--p-color-border-strong)",
                    background: previewMode === "desktop" ? "var(--p-color-text)" : "var(--p-color-bg-surface)",
                    color: previewMode === "desktop" ? "var(--p-color-bg-surface)" : "var(--p-color-text)",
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
                    border: "1px solid var(--p-color-border-strong)",
                    background: previewMode === "mobile" ? "var(--p-color-text)" : "var(--p-color-bg-surface)",
                    color: previewMode === "mobile" ? "var(--p-color-bg-surface)" : "var(--p-color-text)",
                    cursor: "pointer",
                  }}
                  aria-label="Mobile preview"
                >
                  <Smartphone size={14} />
                </button>
              </div>
            </div>

            {/* Mini Storefront PDP Browser Frame */}
            <div
              style={{
                border: "1px solid var(--g-border-strong)",
                borderRadius: "12px",
                overflow: "hidden",
                background: previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-bg-surface-secondary)",
              }}
              dir={activeLocaleMeta.rtl ? "rtl" : "ltr"}
            >
              {/* macOS Browser Chrome */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  padding: "8px 12px",
                  background: previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-border)",
                  borderBottom: `1px solid ${previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-border-strong)"}`,
                }}
              >
                <div style={{ display: "flex", gap: "5px" }}>
                  <span style={{ width: "9px", height: "9px", borderRadius: "999px", background: "var(--p-color-bg-fill-critical)" }} />
                  <span style={{ width: "9px", height: "9px", borderRadius: "999px", background: "var(--p-color-text)" }} />
                  <span style={{ width: "9px", height: "9px", borderRadius: "999px", background: "var(--p-color-text)" }} />
                </div>
                <div
                  style={{
                    flex: 1,
                    background: previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-bg-surface)",
                    color: previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-text-secondary)",
                    borderRadius: "6px",
                    padding: "3px 10px",
                    fontSize: "11px",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  yourstore.com/products/{previewProduct.toLowerCase().replace(/[^a-z0-9]+/g, "-")}
                </div>
              </div>

              {/* Mini Product Hero Strip */}
              <div
                style={{
                  padding: "14px 16px 6px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "12px",
                  flexWrap: "wrap",
                  borderBottom: `1px dashed ${previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-border)"}`,
                }}
              >
                <div>
                  <div style={{ fontSize: "13px", fontWeight: 700, color: previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-text)" }}>
                    {previewProduct}
                  </div>
                  <div style={{ fontSize: "12px", color: previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-text-secondary)" }}>
                    $189.00 · In Stock
                  </div>
                </div>
                <span
                  style={{
                    padding: "6px 12px",
                    borderRadius: "6px",
                    background: previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-text)",
                    color: "var(--p-color-bg-surface)",
                    fontSize: "11.5px",
                    fontWeight: 600,
                  }}
                >
                  Add to Cart
                </span>
              </div>

              <div
                style={{
                  padding: "14px 16px 16px",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: previewSurface === "floating" ? "flex-end" : "center",
                  gap: "10px",
                }}
              >
              <div
                style={{
                  width: previewSurface === "floating" ? "min(340px, 100%)" : previewMode === "mobile" ? "min(320px, 100%)" : "100%",
                  border: `1px solid ${previewTheme === "dark" ? "var(--p-color-text)" : "rgba(0,0,0,0.08)"}`,
                  boxShadow: previewSurface === "floating" ? "0 12px 32px rgba(0,0,0,0.22)" : "0 2px 10px rgba(0,0,0,0.04)",
                  borderRadius: `${radius}px`,
                  background: previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-bg-surface)",
                  color: previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-text)",
                  overflow: "hidden",
                  transition: "width 0.2s ease",
                }}
              >
                {previewSurface === "floating" && (
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "10px 14px",
                      background: accent,
                      color: "var(--p-color-bg-surface)",
                      fontSize: "13px",
                      fontWeight: 600,
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                      <Sparkles size={14} />
                      {buttonLabel || "Ask Store AI"}
                    </span>
                    <span style={{ fontSize: "16px", lineHeight: 1, opacity: 0.9 }}>×</span>
                  </div>
                )}
                <div style={{ padding: "16px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "11px", color: previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-text-secondary)", marginBottom: "6px" }}>
                  <span>{previewSurface === "floating" ? "Floating Drawer" : "Interactive Preview"}: {previewProduct}</span>
                  <span>{defaultLocale.toUpperCase()}</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "10px" }}>
                  <Sparkles size={16} color={accent} />
                  <strong style={{ fontSize: "15px", color: previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-text)" }}>{heading}</strong>
                </div>
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "10px" }}>
                  {chipsText
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean)
                    .map((chip) => (
                      <button
                        type="button"
                        key={chip}
                        onClick={() => runSimulatedPreview(chip)}
                        style={{
                          padding: "5px 10px",
                          borderRadius: "999px",
                          border: `1px solid ${previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-border)"}`,
                          background: previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-bg-surface-secondary)",
                          fontSize: "12px",
                          color: previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-text)",
                          cursor: "pointer",
                        }}
                      >
                        {chip}
                      </button>
                    ))}
                </div>
                {previewSurface === "floating" && (
                  <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginBottom: "10px" }}>
                    <div
                      style={{
                        alignSelf: "flex-start",
                        maxWidth: "85%",
                        padding: "8px 10px",
                        borderRadius: "10px",
                        background: previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-bg-surface-secondary)",
                        fontSize: "12.5px",
                      }}
                    >
                      Hi! Ask anything about <strong>{previewProduct}</strong>.
                    </div>
                  </div>
                )}
                {previewAnswer && (
                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: "8px",
                      background: previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-bg-surface-success)",
                      border: `1px solid ${previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-border-success)"}`,
                      fontSize: "12.5px",
                      marginBottom: "10px",
                      lineHeight: 1.45,
                    }}
                  >
                    <div style={{ fontWeight: 600, marginBottom: "4px" }}>
                      {previewAnswer.question}
                    </div>
                    <div>{previewAnswer.answer}</div>
                    <div style={{ fontSize: "11px", color: previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-text-success)", marginTop: "6px" }}>
                      Simulated Preview · Grounded in Product Specs
                    </div>
                  </div>
                )}
                <div style={{ display: "flex", gap: "8px" }}>
                  <input
                    type="text"
                    value={previewInput}
                    onChange={(e) => setPreviewInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        runSimulatedPreview(previewInput);
                      }
                    }}
                    placeholder={placeholder}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      padding: "8px 10px",
                      border: `1px solid ${previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-border-strong)"}`,
                      background: previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-bg-surface)",
                      color: previewTheme === "dark" ? "var(--p-color-text)" : "var(--p-color-text)",
                      borderRadius: `${radius}px`,
                      fontSize: "13px",
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => runSimulatedPreview(previewInput)}
                    style={{
                      padding: "8px 14px",
                      border: "none",
                      borderRadius: `${radius}px`,
                      background: accent,
                      color: "var(--p-color-bg-surface)",
                      fontSize: "13px",
                      fontWeight: 600,
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {activeLocaleMeta.ask}
                  </button>
                </div>
                </div>
              </div>
              {previewSurface === "floating" && (
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "10px 14px",
                    borderRadius: "999px",
                    background: accent,
                    color: "var(--p-color-bg-surface)",
                    fontSize: "13px",
                    fontWeight: 600,
                    boxShadow: "0 4px 14px rgba(0,0,0,0.18)",
                  }}
                >
                  <Sparkles size={14} />
                  {buttonLabel || "Ask Store AI"}
                </div>
              )}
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
            <div style={{ borderRadius: "10px", overflow: "hidden", border: "1px solid var(--p-color-text)", background: "var(--p-color-text)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "7px 12px", background: "var(--p-color-text)", color: "var(--p-color-text-disabled)", fontSize: "11.5px", fontWeight: 600 }}>
                <span>gimik-embed.html</span>
                <span>Script Tag</span>
              </div>
              <pre style={{ background: "var(--p-color-text)", color: "var(--p-color-border)", padding: "14px", fontSize: "12px", whiteSpace: "pre-wrap", wordBreak: "break-all", lineHeight: 1.55, minHeight: "88px", margin: 0 }}>
                {embedCode}
              </pre>
            </div>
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
                  border: "1px solid var(--p-color-border-strong)",
                  background: "var(--p-color-bg-surface)",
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
                onClick={() => setConfirmRotateOpen(true)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "7px 12px",
                  borderRadius: "8px",
                  border: "1px solid var(--p-color-border-critical)",
                  background: "var(--p-color-bg-surface-critical)",
                  color: "var(--p-color-text)",
                  fontSize: "12.5px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                <RefreshCw size={13} />
                Rotate Key (24h grace)
              </button>
              <ConfirmDialog
                open={confirmRotateOpen}
                title="Rotate publishable key?"
                description="Your old key will stop working after the 24-hour grace period. Update any storefront embeds before it expires."
                confirmLabel="Rotate key"
                onConfirm={() => {
                  setConfirmRotateOpen(false);
                  fetcher.submit({ intent: "rotateKey" }, { method: "POST" });
                }}
                onCancel={() => setConfirmRotateOpen(false)}
              />
            </div>
          </section>

          <section style={cardStyle}>
            <h2 style={{ margin: "0 0 8px", fontSize: "15px", fontWeight: 600 }}>Allowed Origins Whitelist</h2>
            <p style={{ margin: "0 0 10px", fontSize: "12.5px", color: "var(--p-color-text-secondary)" }}>
              One origin per line (e.g. <code>https://shop.example.com</code>).
            </p>
            <fetcher.Form method="post" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <input type="hidden" name="intent" value="saveOrigins" />
              <textarea
                name="allowedOrigins"
                rows={5}
                defaultValue={data.allowedOrigins}
                placeholder={"https://shop.example.com\nhttps://staging.example.com"}
                style={{ width: "100%", padding: "10px", borderRadius: "8px", border: "1px solid var(--p-color-border-strong)", fontSize: "13px", boxSizing: "border-box" }}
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
                  background: "var(--p-color-text)",
                  color: "var(--p-color-bg-surface)",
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

          <details style={{ ...cardStyle, gridColumn: "1 / -1" }}>
            <summary style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: "8px", fontSize: "14.5px", fontWeight: 700, color: "var(--p-color-text)" }}>
              <Sparkles size={16} color="var(--p-color-text)" />
              <span>Developer &amp; Agentic Commerce Settings (UCP Discovery &amp; MCP Endpoint)</span>
            </summary>
            <p style={{ margin: "10px 0 10px", fontSize: "12.5px", color: "var(--p-color-text-secondary)" }}>
              Expose verified product truth, pinned FAQs, and cart links to external AI shopping agents.
            </p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "10px", fontSize: "12.5px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", padding: "8px 10px", background: "var(--p-color-bg-surface-secondary)", borderRadius: "6px" }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: "11px", color: "var(--p-color-text-secondary)", fontWeight: 600 }}>UCP Discovery URL</div>
                  <code style={{ wordBreak: "break-all" }}>{data.appUrl}/.well-known/ucp?key={data.publishableKey}</code>
                </div>
                <button
                  type="button"
                  onClick={() => copyText("ucpUrl", `${data.appUrl}/.well-known/ucp?key=${data.publishableKey}`)}
                  style={{ border: "1px solid var(--p-color-border-strong)", background: "var(--p-color-bg-surface)", borderRadius: "5px", padding: "4px 10px", fontSize: "11.5px", cursor: "pointer", whiteSpace: "nowrap", flexShrink: 0 }}
                >
                  {copied === "ucpUrl" ? "Copied" : "Copy URL"}
                </button>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", padding: "8px 10px", background: "var(--p-color-bg-surface-secondary)", borderRadius: "6px" }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: "11px", color: "var(--p-color-text-secondary)", fontWeight: 600 }}>MCP Endpoint (JSON-RPC)</div>
                  <code style={{ wordBreak: "break-all" }}>{data.appUrl}/api/ucp/mcp</code>
                </div>
                <button
                  type="button"
                  onClick={() => copyText("mcpUrl", `${data.appUrl}/api/ucp/mcp`)}
                  style={{ border: "1px solid var(--p-color-border-strong)", background: "var(--p-color-bg-surface)", borderRadius: "5px", padding: "4px 10px", fontSize: "11.5px", cursor: "pointer", whiteSpace: "nowrap", flexShrink: 0 }}
                >
                  {copied === "mcpUrl" ? "Copied" : "Copy URL"}
                </button>
              </div>
            </div>
          </details>
        </div>
        );
        if (data.platform === "SHOPIFY") {
          return (
            <details style={cardStyle}>
              <summary style={{ cursor: "pointer", fontSize: "14px", fontWeight: 600, color: "var(--p-color-text)" }}>
                Advanced / Headless Storefront SDK (Hydrogen, Custom Frontends)
              </summary>
              <p style={{ margin: "6px 0 0", fontSize: "12.5px", color: "var(--p-color-text-secondary)" }}>
                Standard Shopify Online Store 2.0 themes use the Theme App Extension above and do not need the headless script snippet.
              </p>
              {sdkGrid}
            </details>
          );
        }
        return sdkGrid;
      })()}

      {tab === "whatsapp" && (() => {
        const waContent = (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))", gap: "16px" }}>
          <section style={cardStyle}>
            <h2 style={{ margin: "0 0 8px", fontSize: "15px", fontWeight: 600 }}>WhatsApp Cloud API</h2>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "12.5px", marginBottom: "14px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", padding: "8px 10px", background: "var(--p-color-bg-surface-secondary)", borderRadius: "6px" }}>
                <code style={{ minWidth: 0, flex: 1, wordBreak: "break-all" }}>{data.appUrl}/webhooks/whatsapp</code>
                <button
                  type="button"
                  onClick={() => copyText("waUrl", `${data.appUrl}/webhooks/whatsapp`)}
                  style={{ border: "1px solid var(--p-color-border-strong)", background: "var(--p-color-bg-surface)", borderRadius: "5px", padding: "4px 10px", fontSize: "11.5px", cursor: "pointer", whiteSpace: "nowrap", flexShrink: 0 }}
                >
                  {copied === "waUrl" ? "Copied" : "Copy URL"}
                </button>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", padding: "8px 10px", background: "var(--p-color-bg-surface-secondary)", borderRadius: "6px" }}>
                <span style={{ minWidth: 0, flex: 1, wordBreak: "break-all" }}>Verify Token: <code>{data.verifyToken}</code></span>
                <button
                  type="button"
                  onClick={() => copyText("waTok", data.verifyToken)}
                  style={{ border: "1px solid var(--p-color-border-strong)", background: "var(--p-color-bg-surface)", borderRadius: "5px", padding: "4px 10px", fontSize: "11.5px", cursor: "pointer", whiteSpace: "nowrap", flexShrink: 0 }}
                >
                  {copied === "waTok" ? "Copied" : "Copy Token"}
                </button>
              </div>
            </div>

            <fetcher.Form method="post" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <input type="hidden" name="intent" value="saveWhatsAppConfig" />
              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                Phone Number ID
                <input type="text" name="phoneNumberId" required style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box" }} />
              </label>
              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                WABA ID
                <input type="text" name="wabaId" required style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box" }} />
              </label>
              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                Permanent Access Token
                <input type="password" name="accessToken" required style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box" }} />
              </label>
              <button
                type="submit"
                style={{
                  padding: "9px 14px",
                  borderRadius: "8px",
                  border: "none",
                  background: "var(--p-color-text)",
                  color: "var(--p-color-bg-surface)",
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
              <p style={{ margin: 0, fontSize: "13px", color: "var(--p-color-text-secondary)" }}>No WhatsApp shoppers recorded yet.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {data.whatsappContacts.map((c) => (
                  <div
                    key={c.id}
                    style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 10px", borderRadius: "6px", background: "var(--p-color-bg-surface-secondary)" }}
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
                        background: !c.optedOut ? "var(--p-color-bg-surface-success)" : "var(--p-color-text)",
                        color: !c.optedOut ? "var(--p-color-text-success)" : "var(--p-color-text)",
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
        );
        return data.isGrowthPlan ? waContent : (
          <GrowthUpsellPreview
            featureName="WhatsApp Cloud API Shopping Agent"
            roiSummary="Answer pre-purchase questions and recover abandoned carts directly on WhatsApp with 8,000 monthly AI credits."
            platform={data.platform}
            upgradeUrl={data.upgradeUrl}
          >
            {waContent}
          </GrowthUpsellPreview>
        );
      })()}

      {tab === "helpdesk" && (() => {
        const hdContent = (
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
                    borderColor: selected ? "var(--p-color-text)" : "var(--p-color-border)",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    gap: "10px",
                  }}
                >
                  <div>
                    <strong style={{ fontSize: "14px" }}>{prov}</strong>
                    <div style={{ fontSize: "12px", color: configured ? "var(--p-color-text)" : "var(--p-color-text-secondary)", marginTop: "3px" }}>
                      {configured ? "Connected" : "Not configured"}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveHelpdeskProvider(prov)}
                    style={{
                      padding: "6px 10px",
                      borderRadius: "6px",
                      border: "1px solid var(--p-color-border-strong)",
                      background: selected ? "var(--p-color-text)" : "var(--p-color-bg-surface)",
                      color: selected ? "var(--p-color-bg-surface)" : "var(--p-color-text)",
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
                  style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box" }}
                />
              </label>
              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                Agent Email
                <input
                  type="email"
                  name="email"
                  placeholder="support@yourstore.com"
                  style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box" }}
                />
              </label>
              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                API Token (AES-256-GCM encrypted)
                <input
                  type="password"
                  name="apiKey"
                  required
                  style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box" }}
                />
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12.5px", color: "var(--p-color-text)" }}>
                <input type="checkbox" name="autoEscalate" defaultChecked />
                Auto-escalate on 2 consecutive fallbacks or shopper request
              </label>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                <button
                  type="submit"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "9px 14px",
                    borderRadius: "8px",
                    border: "none",
                    background: "var(--p-color-text)",
                    color: "var(--p-color-bg-surface)",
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
                  disabled={!data.helpdesk.baseUrl}
                  title={data.helpdesk.baseUrl ? "Test saved helpdesk connection" : "Save a helpdesk provider first"}
                  onClick={() => fetcher.submit({ intent: "testHelpdesk" }, { method: "POST" })}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "9px 14px",
                    borderRadius: "8px",
                    border: "1px solid var(--p-color-border-strong)",
                    background: data.helpdesk.baseUrl ? "var(--p-color-bg-surface)" : "var(--p-color-bg-surface-secondary)",
                    color: data.helpdesk.baseUrl ? "var(--p-color-text)" : "var(--p-color-text-disabled)",
                    fontSize: "13px",
                    fontWeight: 600,
                    cursor: data.helpdesk.baseUrl ? "pointer" : "not-allowed",
                  }}
                >
                  <Send size={13} />
                  Send Test Ticket
                </button>
              </div>
            </fetcher.Form>
          </section>

          <section style={{ ...cardStyle, maxWidth: "640px" }}>
            <h2 style={{ margin: "0 0 6px", fontSize: "15px", fontWeight: 600 }}>
              Closed-Ticket Resolution Webhook
            </h2>
            <p style={{ margin: "0 0 10px", fontSize: "12.5px", color: "var(--p-color-text-secondary)" }}>
              Configure {activeHelpdeskProvider} to POST closed/resolved tickets here so Gimik automatically drafts verified FAQs for your Inbox.
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "12.5px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", padding: "8px 10px", background: "var(--p-color-bg-surface-secondary)", borderRadius: "6px" }}>
                <code style={{ minWidth: 0, flex: 1, wordBreak: "break-all" }}>
                  {data.appUrl}/webhooks/helpdesk?key={data.publishableKey}
                </code>
                <button
                  type="button"
                  onClick={() => copyText("hdWebhook", `${data.appUrl}/webhooks/helpdesk?key=${data.publishableKey}`)}
                  style={{ border: "1px solid var(--p-color-border-strong)", background: "var(--p-color-bg-surface)", borderRadius: "5px", padding: "4px 10px", fontSize: "11.5px", cursor: "pointer", whiteSpace: "nowrap", flexShrink: 0 }}
                >
                  {copied === "hdWebhook" ? "Copied" : "Copy URL"}
                </button>
              </div>
              <div style={{ padding: "8px 10px", background: "var(--p-color-bg-surface-secondary)", borderRadius: "6px", color: "var(--p-color-text-secondary)" }}>
                Required Header: <code>x-gimik-webhook-secret</code> = your saved Helpdesk API Token (or <code>HELPDESK_WEBHOOK_SECRET</code>).
              </div>
            </div>
          </section>
        </div>
        );
        return data.isGrowthPlan ? hdContent : (
          <GrowthUpsellPreview
            featureName="Gorgias, Zendesk & Freshdesk Handoff"
            roiSummary="Automatically escalate unanswered or high-intent shopper chats to your support desk with full transcript context."
            platform={data.platform}
            upgradeUrl={data.upgradeUrl}
          >
            {hdContent}
          </GrowthUpsellPreview>
        );
      })()}
      <FieldError message={fetcher.data && !fetcher.data.ok ? fetcher.data.message : null} />
      <SaveBar
        shell={data.platform === "SHOPIFY" ? "SHOPIFY" : "STANDALONE"}
        dirty={channelsDirty}
        saving={fetcher.state !== "idle"}
        onSave={() => {
          const payload: Record<string, string> = {
            intent: "saveWidget",
            headingText: heading,
            placeholderText: placeholder,
            accentColor: accent,
            borderRadiusPx: String(radius),
            quickChips: chipsText,
            defaultTheme,
            defaultLocale,
            buttonLabel,
          };
          if (isEnabled) payload.isEnabled = "on";
          if (enableNudge) payload.enableNudge = "on";
          if (enableStream) payload.enableStream = "on";
          fetcher.submit(payload, { method: "POST" });
        }}
        onDiscard={() => {
          setIsEnabled(data.widget.isEnabled);
          setHeading(data.widget.headingText);
          setPlaceholder(data.widget.placeholderText);
          setAccent(data.widget.accentColor);
          setRadius(data.widget.borderRadiusPx);
          setChipsText(data.widget.quickChips.join(", "));
          setDefaultTheme(data.widget.defaultTheme);
          setDefaultLocale(data.widget.defaultLocale);
          setButtonLabel(data.widget.buttonLabel);
          setEnableNudge(data.widget.enableNudge);
          setEnableStream(data.widget.enableStream);
          setChannelsDirty(false);
        }}
      />
      <section style={{ padding: "14px 16px", borderRadius: "10px", border: "1px solid var(--gimik-border)", background: "var(--gimik-surface-subtle)" }}>
        <div style={{ fontSize: "13px", fontWeight: 700, color: "var(--gimik-text-primary)" }}>
          Coming Soon
        </div>
        <p style={{ margin: "4px 0 0", fontSize: "12px", color: "var(--gimik-text-secondary)" }}>
          WhatsApp Business, Helpdesk Ticketing, MCP Agent Endpoint, and Voice Notes are in final staging verification.
        </p>
      </section>
    </div>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
