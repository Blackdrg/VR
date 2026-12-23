import { useEffect, useState } from "react";
import { StatusBadge, type AppShellMode } from "./ui";

export function WidgetStatusCard({
  shell,
  isShopify,
}: {
  shell: AppShellMode;
  isShopify: boolean;
}) {
  const [embedActive, setEmbedActive] = useState<boolean | null>(null);
  const [blockActive, setBlockActive] = useState<boolean | null>(null);

  useEffect(() => {
    if (!isShopify || typeof window === "undefined") return;
    const shopifyGlobal = (window as unknown as {
      shopify?: {
        app?: {
          extensions?: () => Promise<
            Array<{
              handle?: string;
              activations?: Array<{ target?: string; status?: string }>;
            }>
          >;
        };
      };
    }).shopify;

    shopifyGlobal?.app
      ?.extensions?.()
      .then((exts) => {
        const list = Array.isArray(exts) ? exts : [];
        const hasEmbed = list.some((e) =>
          e.activations?.some((a) => a.target?.includes("body") && a.status === "active"),
        );
        const hasBlock = list.some((e) =>
          e.activations?.some((a) => a.target?.includes("section") && a.status === "active"),
        );
        setEmbedActive(hasEmbed);
        setBlockActive(hasBlock);
      })
      .catch(() => {
        setEmbedActive(false);
        setBlockActive(false);
      });
  }, [isShopify]);

  const live = Boolean(embedActive || blockActive);

  return (
    <section
      style={{
        background: "var(--gimik-surface)",
        border: "1px solid var(--gimik-border)",
        borderRadius: "var(--gimik-radius-lg)",
        padding: "16px 20px",
        marginBottom: "16px",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: "16px", color: "var(--gimik-ink)" }}>
            Storefront widget status
          </h2>
          <p style={{ margin: "4px 0 0", fontSize: "14px", color: "var(--gimik-muted)" }}>
            {isShopify
              ? "Shows whether your theme app block or floating launcher embed is active."
              : "Active when your storefront script tag is installed."}
          </p>
        </div>
        <StatusBadge shell={shell} tone={live ? "success" : "warning"}>
          {live ? "Live" : "Not detected"}
        </StatusBadge>
      </div>
    </section>
  );
}
