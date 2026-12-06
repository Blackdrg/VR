import { useEffect, useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import prisma from "../db.server";
import { ensureShopRecord } from "../services/billing.server";
import { authenticate } from "../shopify.server";
import { recordAuditLog } from "../utils/audit.server";

function parseChips(raw: string | null | undefined): [string, string, string] {
  const defaults: [string, string, string] = [
    "Shipping time?",
    "Return policy?",
    "Size & fit?",
  ];
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return [
        String(parsed[0] || defaults[0]),
        String(parsed[1] || defaults[1]),
        String(parsed[2] || defaults[2]),
      ];
    }
  } catch {
    // fallback
  }
  return defaults;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = await ensureShopRecord(session.shop);
  const config = shop.widgetConfig;

  return {
    planTier: shop.planTier,
    isEnabled: config?.isEnabled ?? true,
    headingText: config?.headingText ?? "Have a question about this product?",
    placeholderText:
      config?.placeholderText ?? "Ask about sizing, shipping, returns...",
    accentColor: config?.accentColor ?? "#111827",
    borderRadiusPx: config?.borderRadiusPx ?? 8,
    chips: parseChips(config?.quickChips),
    customInstructions: config?.customInstructions ?? "",
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = await ensureShopRecord(session.shop);
  const formData = await request.formData();

  const isEnabled = formData.get("isEnabled") === "true";
  const headingText = String(formData.get("headingText") || "").slice(0, 120);
  const placeholderText = String(formData.get("placeholderText") || "").slice(
    0,
    120,
  );
  const rawColor = String(formData.get("accentColor") || "#111827").trim();
  const accentColor = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : "#111827";
  const borderRadiusPx = Math.min(
    20,
    Math.max(0, Number(formData.get("borderRadiusPx") || 8)),
  );
  const chips = [
    String(formData.get("chip1") || "Shipping time?").slice(0, 40),
    String(formData.get("chip2") || "Return policy?").slice(0, 40),
    String(formData.get("chip3") || "Size & fit?").slice(0, 40),
  ];
  const isPaid = shop.planTier === "PRO" || shop.planTier === "GROWTH";
  const customInstructions = isPaid
    ? String(formData.get("customInstructions") || "").slice(0, 500)
    : shop.widgetConfig?.customInstructions ?? "";

  await prisma.widgetConfig.upsert({
    where: { shopId: shop.id },
    update: {
      isEnabled,
      headingText,
      placeholderText,
      accentColor,
      borderRadiusPx,
      quickChips: JSON.stringify(chips),
      customInstructions: customInstructions || null,
    },
    create: {
      shopId: shop.id,
      isEnabled,
      headingText,
      placeholderText,
      accentColor,
      borderRadiusPx,
      quickChips: JSON.stringify(chips),
      customInstructions: customInstructions || null,
    },
  });

  await recordAuditLog({
    shopId: shop.id,
    actor: session.shop,
    action: "WIDGET_CONFIG_UPDATED",
    resource: `WidgetConfig:${shop.id}`,
    metadata: { isEnabled, accentColor, borderRadiusPx },
  });

  return { saved: true };
};

export default function CustomizePage() {
  const initial = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const shopify = useAppBridge();

  const [isEnabled, setIsEnabled] = useState(initial.isEnabled);
  const [headingText, setHeadingText] = useState(initial.headingText);
  const [placeholderText, setPlaceholderText] = useState(
    initial.placeholderText,
  );
  const [accentColor, setAccentColor] = useState(initial.accentColor);
  const [borderRadiusPx, setBorderRadiusPx] = useState(initial.borderRadiusPx);
  const [chip1, setChip1] = useState(initial.chips[0]);
  const [chip2, setChip2] = useState(initial.chips[1]);
  const [chip3, setChip3] = useState(initial.chips[2]);
  const [customInstructions, setCustomInstructions] = useState(
    initial.customInstructions,
  );

  useEffect(() => {
    if (fetcher.data?.saved) {
      shopify.toast.show("Widget settings saved");
    }
  }, [fetcher.data, shopify]);

  const handleSave = () => {
    fetcher.submit(
      {
        isEnabled: String(isEnabled),
        headingText,
        placeholderText,
        accentColor,
        borderRadiusPx: String(borderRadiusPx),
        chip1,
        chip2,
        chip3,
        customInstructions,
      },
      { method: "POST" },
    );
  };

  return (
    <s-page heading="Customize Widget">
      <s-button
        slot="secondary-actions"
        href="/app"
        variant="tertiary"
      >
        ← Back to Dashboard
      </s-button>
      <s-button
        slot="primary-action"
        variant="primary"
        onClick={handleSave}
        {...(fetcher.state !== "idle" ? { loading: true } : {})}
      >
        Save Settings
      </s-button>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
          gap: "20px",
          alignItems: "start",
        }}
      >
        <s-section heading="Appearance &amp; AI Rules">
          <s-stack direction="block" gap="base">
            <label style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <input
                type="checkbox"
                checked={isEnabled}
                onChange={(e) => setIsEnabled(e.target.checked)}
              />
              <span>Enable widget on storefront</span>
            </label>

            <label>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>Heading Text</div>
              <input
                type="text"
                value={headingText}
                onChange={(e) => setHeadingText(e.target.value)}
                style={{ width: "100%", padding: 8, borderRadius: 6, border: "1px solid #d1d5db" }}
              />
            </label>

            <label>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>Input Placeholder</div>
              <input
                type="text"
                value={placeholderText}
                onChange={(e) => setPlaceholderText(e.target.value)}
                style={{ width: "100%", padding: 8, borderRadius: 6, border: "1px solid #d1d5db" }}
              />
            </label>

            <div style={{ display: "flex", gap: "16px" }}>
              <label>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>Accent Color</div>
                <input
                  type="color"
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                />
              </label>

              <label style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>
                  Corner Radius ({borderRadiusPx}px)
                </div>
                <input
                  type="range"
                  min={0}
                  max={20}
                  step={2}
                  value={borderRadiusPx}
                  onChange={(e) => setBorderRadiusPx(Number(e.target.value))}
                  style={{ width: "100%" }}
                />
              </label>
            </div>

            <div>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>Quick-Chips (3)</div>
              <s-stack direction="block" gap="small">
                <input
                  type="text"
                  value={chip1}
                  onChange={(e) => setChip1(e.target.value)}
                  style={{ width: "100%", padding: 6, borderRadius: 6, border: "1px solid #d1d5db" }}
                />
                <input
                  type="text"
                  value={chip2}
                  onChange={(e) => setChip2(e.target.value)}
                  style={{ width: "100%", padding: 6, borderRadius: 6, border: "1px solid #d1d5db" }}
                />
                <input
                  type="text"
                  value={chip3}
                  onChange={(e) => setChip3(e.target.value)}
                  style={{ width: "100%", padding: 6, borderRadius: 6, border: "1px solid #d1d5db" }}
                />
              </s-stack>
            </div>

            <label>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  fontWeight: 600,
                  marginBottom: 4,
                }}
              >
                <span>Custom Store Instructions (max 500 chars)</span>
                {initial.planTier === "FREE" && (
                  <s-badge tone="info">Pro / Growth Plan</s-badge>
                )}
              </div>
              <textarea
                rows={4}
                maxLength={500}
                disabled={initial.planTier === "FREE"}
                value={customInstructions}
                onChange={(e) => setCustomInstructions(e.target.value)}
                placeholder="e.g., Mention our 2-year warranty on all leather goods."
                style={{
                  width: "100%",
                  padding: 8,
                  borderRadius: 6,
                  border: "1px solid #d1d5db",
                  background:
                    initial.planTier === "FREE" ? "#f3f4f6" : "#ffffff",
                }}
              />
              {initial.planTier === "FREE" && (
                <div style={{ marginTop: 4, fontSize: 12 }}>
                  <s-link href="/app/billing">
                    Upgrade to Pro or Growth
                  </s-link>{" "}
                  to unlock custom AI store instructions.
                </div>
              )}
            </label>
          </s-stack>
        </s-section>

        <s-section heading="Live Storefront Preview">
          <div
            style={{
              border: "1px solid rgba(0,0,0,0.12)",
              borderRadius: `${borderRadiusPx}px`,
              padding: "16px",
              background: "#ffffff",
              opacity: isEnabled ? 1 : 0.45,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <span
                style={{
                  background: accentColor,
                  color: "#fff",
                  fontSize: 11,
                  fontWeight: 700,
                  padding: "2px 6px",
                  borderRadius: 4,
                }}
              >
                AI
              </span>
              <strong style={{ fontSize: 15 }}>{headingText}</strong>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
              {[chip1, chip2, chip3].map((chip, idx) => (
                <span
                  key={idx}
                  style={{
                    border: "1px solid rgba(0,0,0,0.14)",
                    background: "#f9fafb",
                    borderRadius: 999,
                    padding: "4px 10px",
                    fontSize: 12,
                  }}
                >
                  {chip}
                </span>
              ))}
            </div>

            <div style={{ display: "flex", gap: 8 }}>
              <input
                type="text"
                readOnly
                placeholder={placeholderText}
                style={{
                  flex: 1,
                  padding: "8px 10px",
                  borderRadius: `${Math.max(0, borderRadiusPx - 2)}px`,
                  border: "1px solid rgba(0,0,0,0.18)",
                }}
              />
              <button
                type="button"
                style={{
                  background: accentColor,
                  color: "#fff",
                  border: "none",
                  borderRadius: `${Math.max(0, borderRadiusPx - 2)}px`,
                  padding: "8px 16px",
                  fontWeight: 600,
                }}
              >
                Ask
              </button>
            </div>
          </div>
        </s-section>
      </div>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
