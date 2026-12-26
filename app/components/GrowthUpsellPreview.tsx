import { Link } from "react-router";
import { Lock, Sparkles } from "lucide-react";

export function GrowthUpsellPreview({
  featureName,
  roiSummary,
  platform,
  upgradeUrl,
  children,
}: {
  featureName: string;
  roiSummary: string;
  platform: string;
  upgradeUrl: string;
  children?: React.ReactNode;
}) {
  const isShopify = platform === "SHOPIFY";

  return (
    <div style={{ position: "relative", borderRadius: "10px", overflow: "hidden" }}>
      {children && (
        <div
          aria-hidden="true"
          style={{
            filter: "blur(5px)",
            opacity: 0.45,
            pointerEvents: "none",
            userSelect: "none",
          }}
        >
          {children}
        </div>
      )}
      <div
        style={{
          position: children ? "absolute" : "relative",
          inset: children ? 0 : undefined,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px",
          background: children ? "rgba(248, 250, 252, 0.78)" : "var(--p-color-bg-surface-secondary)",
          border: "1px solid var(--p-color-border)",
          borderRadius: "10px",
        }}
      >
        <div
          style={{
            maxWidth: "460px",
            background: "var(--p-color-bg-surface)",
            border: "1px solid var(--p-color-border-strong)",
            borderRadius: "12px",
            padding: "20px",
            boxShadow: "0 8px 24px rgba(15, 23, 42, 0.08)",
            textAlign: "center",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: "10px",
          }}
        >
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              fontSize: "11.5px",
              fontWeight: 700,
              padding: "3px 10px",
              borderRadius: "999px",
              background: "var(--p-color-bg-surface-warning)",
              color: "var(--p-color-text-warning)",
            }}
          >
            <Lock size={12} />
            Growth Plan ($49/mo)
          </span>
          <h3 style={{ margin: 0, fontSize: "17px", fontWeight: 700, color: "var(--p-color-text)" }}>
            Unlock {featureName}
          </h3>
          <p style={{ margin: 0, fontSize: "13px", color: "var(--p-color-text-secondary)", lineHeight: 1.5 }}>
            {roiSummary}
          </p>
          {isShopify ? (
            <a
              href={upgradeUrl}
              target="_top"
              rel="noopener noreferrer"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                marginTop: "4px",
                padding: "9px 16px",
                borderRadius: "8px",
                background: "var(--p-color-text)",
                color: "var(--p-color-bg-surface)",
                fontSize: "13px",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              <Sparkles size={14} />
              Upgrade to Growth ($49/mo)
            </a>
          ) : (
            <Link
              to={upgradeUrl}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                marginTop: "4px",
                padding: "9px 16px",
                borderRadius: "8px",
                background: "var(--p-color-text)",
                color: "var(--p-color-bg-surface)",
                fontSize: "13px",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              <Sparkles size={14} />
              Upgrade to Growth ($49/mo)
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
