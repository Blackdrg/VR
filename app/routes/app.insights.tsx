import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Link, useFetcher, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Copy,
  Download,
  Pin,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { ConversionFunnelBar } from "../components/Charts";
import { GrowthUpsellPreview } from "../components/GrowthUpsellPreview";
import prisma from "../db.server";
import {
  getManagedPricingUrl,
  isGrowthOrAbove,
} from "../services/billing.server";
import {
  hashQuestion,
  normalizeQuestion,
  saveCachedAnswer,
} from "../services/cache.server";
import { buildObjectionReport } from "../services/objection-intelligence.server";
import { assertRole, resolveAdminContext } from "../utils/admin-session.server";
import { syncPinnedFaqsMetafield } from "../services/sync.server";
import { recordAuditLog } from "../utils/audit.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const ctx = await resolveAdminContext(request);
  const { shop, platform } = ctx;
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [report, questionCount30d, deflectedCount30d, atcCount30d, orderAgg, products, impressionLogs, pinnedFaqs] =
    await Promise.all([
      buildObjectionReport(shop.id, 14),
      prisma.questionLog.count({
        where: { shopId: shop.id, createdAt: { gte: thirtyDaysAgo } },
      }),
      prisma.questionLog.count({
        where: {
          shopId: shop.id,
          createdAt: { gte: thirtyDaysAgo },
          wasFallback: false,
        },
      }),
      prisma.atcEvent.count({
        where: { shopId: shop.id, createdAt: { gte: thirtyDaysAgo } },
      }),
      prisma.orderAttribution.aggregate({
        where: { shopId: shop.id, createdAt: { gte: thirtyDaysAgo } },
        _sum: { totalPrice: true },
        _count: { _all: true },
      }),
      prisma.productContext.findMany({
        where: { shopId: shop.id },
        take: 50,
        select: { id: true, shopifyProductId: true, title: true },
      }),
      prisma.auditLog.findMany({
        where: {
          tenantId: ctx.tenantId,
          action: "WIDGET_IMPRESSION_BATCH",
          createdAt: { gte: thirtyDaysAgo },
        },
        select: { metadataJson: true },
        take: 1000,
      }),
      prisma.faqCache.findMany({
        where: { shopId: shop.id, isPinned: true },
        select: { questionHash: true },
        take: 250,
      }),
    ]);

  const pinnedSet = new Set(pinnedFaqs.map((f) => f.questionHash));

  const impressions = impressionLogs.reduce((sum, row) => {
    if (!row.metadataJson) return sum + 1;
    try {
      const parsed = JSON.parse(row.metadataJson) as { count?: number };
      return sum + (typeof parsed.count === "number" ? parsed.count : 1);
    } catch {
      return sum + 1;
    }
  }, 0);
  const attributedGmv = Number(orderAgg._sum?.totalPrice ?? 0);
  const estimatedSupportSavedUsd = deflectedCount30d * 4;

  const effectivePlan = (shop.planTier || "PRO").toUpperCase();
  const isGrowthPlan =
    effectivePlan === "GROWTH" || effectivePlan === "ENTERPRISE";
  const upgradeUrl =
    platform === "SHOPIFY" ? getManagedPricingUrl(ctx.shopDomain) : "/pricing";

  return {
    platform,
    isGrowthPlan,
    upgradeUrl,
    funnel: {
      impressions,
      questions: questionCount30d,
      deflectedTickets: deflectedCount30d,
      estimatedSupportSavedUsd,
      atcEvents: atcCount30d,
      orders: orderAgg._count?._all ?? 0,
      attributedGmv,
    },
    analyzedQuestions: report.analyzedQuestions,
    clusters: report.clusters.map((c) => ({
      ...c,
      isPinned: pinnedSet.has(
        hashQuestion(normalizeQuestion(c.sampleQuestions[0] || c.theme)),
      ),
    })),
    products,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const ctx = await resolveAdminContext(request);
  assertRole(ctx, ["OWNER", "ADMIN"]);
  const { shop, tenantId, admin } = ctx;
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "");

  if (intent === "pinObjection") {
    const question = String(formData.get("question") || "").trim();
    const answer = String(formData.get("answer") || "").trim();
    const productId = String(formData.get("shopifyProductId") || "STOREWIDE");
    const theme = String(formData.get("theme") || "");
    if (!question || !answer) {
      return { ok: false, message: "Question and answer are required." };
    }
    const questionHash = hashQuestion(normalizeQuestion(question));
    const existingPinned = await prisma.faqCache.findFirst({
      where: {
        shopId: shop.id,
        shopifyProductId: productId,
        questionHash,
        isPinned: true,
      },
      select: { id: true },
    });
    if (existingPinned) {
      return { ok: true, pinnedTheme: theme, message: "Already pinned as a live FAQ." };
    }
    await saveCachedAnswer({
      shopId: shop.id,
      shopifyProductId: productId,
      questionHash,
      originalQuestion: question,
      answerText: answer,
      scope: productId === "STOREWIDE" ? "POLICY" : "PRODUCT",
    });
    await prisma.faqCache.updateMany({
      where: { shopId: shop.id, shopifyProductId: productId, questionHash },
      data: { isPinned: true, isMerchantEdited: true },
    });
    await recordAuditLog({
      shopId: shop.id,
      tenantId,
      actor: ctx.userId ?? "merchant",
      action: "OBJECTION_PINNED_AS_FAQ",
      resource: productId,
      metadata: { question },
    });
    if (admin && productId !== "STOREWIDE") {
      syncPinnedFaqsMetafield(admin, shop.id, productId).catch(() => {});
    }
    return { ok: true, pinnedTheme: theme, message: "Pinned objection as a live FAQ." };
  }

  if (intent === "applyPdpPatch") {
    if (!isGrowthOrAbove(shop.planTier)) {
      return {
        ok: false,
        message: "Upgrade to Growth ($49/mo) to use 1-Click Shopify PDP Patch.",
      };
    }
    const shopifyProductId = String(formData.get("shopifyProductId") || "").trim();
    const patchText = String(formData.get("patchText") || "").trim();
    if (!admin) {
      return {
        ok: false,
        message: "1-Click Shopify PDP Patch requires a connected Shopify store.",
      };
    }
    if (!shopifyProductId || !patchText) {
      return { ok: false, message: "Select a product and patch text." };
    }
    const res = await admin.graphql(
      `#graphql
      mutation metafieldsSet($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          userErrors { field message }
        }
      }`,
      {
        variables: {
          metafields: [
            {
              ownerId: shopifyProductId,
              namespace: "gimik_faq",
              key: "pdp_patch",
              type: "multi_line_text_field",
              value: patchText,
            },
          ],
        },
      },
    );
    const json = (await res.json()) as {
      data?: { metafieldsSet?: { userErrors?: Array<{ message: string }> } };
    };
    const errors = json.data?.metafieldsSet?.userErrors ?? [];
    if (errors.length > 0) {
      return { ok: false, message: errors.map((e) => e.message).join("; ") };
    }
    await recordAuditLog({
      shopId: shop.id,
      tenantId,
      actor: ctx.userId ?? "merchant",
      action: "PDP_PATCH_APPLIED",
      resource: shopifyProductId,
    });
    return {
      ok: true,
      message: "Applied PDP patch to Shopify product metafield (gimik_faq.pdp_patch).",
    };
  }

  return { ok: false, message: "Unknown action" };
};

const cardStyle: React.CSSProperties = {
  background: "var(--p-color-bg-surface)",
  border: "1px solid var(--p-color-border)",
  borderRadius: "10px",
  padding: "16px",
};

export default function InsightsPage() {
  const data = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const [selectedProductId, setSelectedProductId] = useState(
    data.products[0]?.shopifyProductId ?? "",
  );
  const [copiedTheme, setCopiedTheme] = useState<string | null>(null);
  const [optimisticPinned, setOptimisticPinned] = useState<Record<string, boolean>>({});

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: "22px", fontWeight: 700, color: "var(--p-color-text)" }}>
            Revenue &amp; Insights
          </h1>
          <p style={{ margin: "4px 0 0", fontSize: "13px", color: "var(--p-color-text-secondary)" }}>
            30-day conversion funnel, ticket deflection savings, and multilingual shopper objection clusters.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <a
            href="/app/export/objections"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "7px 12px",
              borderRadius: "8px",
              border: "1px solid var(--p-color-border-strong)",
              background: "var(--p-color-bg-surface)",
              color: "var(--p-color-text)",
              fontSize: "12.5px",
              fontWeight: 600,
              textDecoration: "none",
              whiteSpace: "nowrap",
            }}
          >
            <Download size={13} />
            Export Objections CSV
          </a>
          <a
            href="/app/export/attribution"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "7px 12px",
              borderRadius: "8px",
              border: "1px solid var(--p-color-border-strong)",
              background: "var(--p-color-bg-surface)",
              color: "var(--p-color-text)",
              fontSize: "12.5px",
              fontWeight: 600,
              textDecoration: "none",
              whiteSpace: "nowrap",
            }}
          >
            <Download size={13} />
            Export Attribution CSV
          </a>
        </div>
      </div>

      {fetcher.data?.message && (
        <div
          style={{
            padding: "10px 14px",
            borderRadius: "8px",
            background: fetcher.data.ok ? "var(--p-color-bg-surface-success)" : "var(--p-color-bg-surface-critical)",
            border: `1px solid ${fetcher.data.ok ? "var(--p-color-border-success)" : "var(--p-color-border-critical)"}`,
            color: fetcher.data.ok ? "var(--p-color-text-success)" : "var(--p-color-text)",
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

      {/* Conversion Funnel (4-card balanced strip) */}
      <div className="gimik-kpi-4col">
        <div className="gimik-card-elevated">
          <div className="gimik-kpi-label">Widget Views (30d)</div>
          <div className="gimik-kpi-value">
            {data.funnel.impressions.toLocaleString()}
          </div>
          <div className="gimik-kpi-sub">
            Storefront impressions
          </div>
        </div>
        <div className="gimik-card-elevated">
          <div className="gimik-kpi-label">Questions Asked</div>
          <div className="gimik-kpi-value">
            {data.funnel.questions.toLocaleString()}
          </div>
          <div className="gimik-kpi-sub" style={{ color: "var(--p-color-text)" }}>
            {data.funnel.deflectedTickets.toLocaleString()} deflected (~${data.funnel.estimatedSupportSavedUsd.toLocaleString()} saved)
          </div>
        </div>
        <div className="gimik-card-elevated">
          <div className="gimik-kpi-label">Add-to-Cart Events</div>
          <div className="gimik-kpi-value">
            {data.funnel.atcEvents.toLocaleString()}
          </div>
          <div className="gimik-kpi-sub">
            24h Q&amp;A-assisted ATCs
          </div>
        </div>
        <div className="gimik-card-elevated">
          <div className="gimik-kpi-label">
            <TrendingUp size={14} color="var(--p-color-text)" />
            <span>Attributed GMV</span>
          </div>
          <div className="gimik-kpi-value">
            ${data.funnel.attributedGmv.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="gimik-kpi-sub">
            {data.funnel.orders} orders
          </div>
        </div>
      </div>

      {/* Visual Conversion Funnel Bar */}
      <section className="gimik-card-elevated">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px", flexWrap: "wrap", gap: "8px" }}>
          <h2 style={{ margin: 0, fontSize: "15px", fontWeight: 700, color: "var(--p-color-text)" }}>
            30-Day Conversion Funnel
          </h2>
          <span className="gimik-pill-badge is-indigo">Step-to-step conversion</span>
        </div>
        <ConversionFunnelBar
          steps={[
            { label: "Widget Views", value: data.funnel.impressions, color: "var(--p-color-bg-fill-brand)" },
            { label: "Questions Asked", value: data.funnel.questions, color: "var(--p-color-bg-fill-brand)" },
            { label: "Add-to-Cart Events", value: data.funnel.atcEvents, color: "var(--p-color-text)" },
            { label: "Attributed Orders", value: data.funnel.orders, color: "var(--p-color-text)" },
          ]}
        />
      </section>

      {/* Objection Clusters */}
      {(() => {
        const clustersSection = (
      <section style={cardStyle}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginBottom: "14px" }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <BarChart3 size={16} />
              <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 600 }}>
                Objection Clusters ({data.analyzedQuestions} questions analyzed)
              </h2>
            </div>
            <div style={{ fontSize: "12px", color: "var(--p-color-text-secondary)", marginTop: "2px" }}>
              Store-wide shopper objection themes · select a target product for pins &amp; PDP patches
            </div>
          </div>
          {data.products.length > 0 && (
            <label style={{ fontSize: "12.5px", display: "inline-flex", alignItems: "center", gap: "8px", whiteSpace: "nowrap", flexShrink: 0 }}>
              <span>Target Product for Patch:</span>
              <select
                value={selectedProductId}
                onChange={(e) => setSelectedProductId(e.target.value)}
                style={{ padding: "5px 8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", fontSize: "12.5px", maxWidth: "220px" }}
              >
                {data.products.map((p) => (
                  <option key={p.id} value={p.shopifyProductId}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {data.clusters.length === 0 ? (
          <div style={{ padding: "18px 0", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: "10px" }}>
            <p style={{ margin: 0, fontSize: "13px", color: "var(--p-color-text-secondary)" }}>
              No shopper questions recorded in the last 14 days yet.
            </p>
            <Link
              to="/app/knowledge?tab=ai"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "7px 12px",
                borderRadius: "8px",
                background: "var(--p-color-text)",
                color: "var(--p-color-bg-surface)",
                fontSize: "12.5px",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              <Sparkles size={13} />
              Send a test question in AI Studio
            </Link>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            {data.clusters.map((cluster) => (
              <div
                key={cluster.theme}
                style={{
                  padding: "14px",
                  borderRadius: "8px",
                  border: "1px solid var(--p-color-border)",
                  background: "var(--p-color-bg-surface-secondary)",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <AlertTriangle size={15} color="var(--p-color-text-warning)" />
                    <strong style={{ fontSize: "14px", textTransform: "capitalize" }}>
                      {cluster.theme.replace(/[-_]/g, " ")}
                    </strong>
                    <span style={{ fontSize: "12px", color: "var(--p-color-text-secondary)" }}>
                      {cluster.questionCount} questions · {cluster.fallbackCount} fallbacks · {cluster.negativeVoteCount} negative votes
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    {(() => {
                      const isPinned = Boolean(cluster.isPinned || optimisticPinned[cluster.theme]);
                      return (
                        <button
                          type="button"
                          disabled={isPinned}
                          onClick={() => {
                            setOptimisticPinned((prev) => ({ ...prev, [cluster.theme]: true }));
                            fetcher.submit(
                              {
                                intent: "pinObjection",
                                theme: cluster.theme,
                                shopifyProductId: selectedProductId || "STOREWIDE",
                                question: cluster.sampleQuestions[0] || cluster.theme,
                                answer: cluster.pdpPatchSuggestion,
                              },
                              { method: "POST" },
                            );
                          }}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "5px",
                            padding: "6px 10px",
                            borderRadius: "6px",
                            border: isPinned ? "1px solid var(--p-color-text)" : "1px solid var(--p-color-border-strong)",
                            background: isPinned ? "var(--p-color-bg-surface-success)" : "var(--p-color-bg-surface)",
                            color: isPinned ? "var(--p-color-text-success)" : "var(--p-color-text)",
                            fontSize: "12px",
                            fontWeight: 600,
                            cursor: isPinned ? "default" : "pointer",
                          }}
                        >
                          <Pin size={13} />
                          {isPinned ? "Pinned ✓" : "Pin as FAQ"}
                        </button>
                      );
                    })()}
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(cluster.pdpPatchSuggestion);
                        setCopiedTheme(cluster.theme);
                        setTimeout(() => setCopiedTheme(null), 1500);
                      }}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "5px",
                        padding: "6px 10px",
                        borderRadius: "6px",
                        border: "1px solid var(--p-color-border-strong)",
                        background: "var(--p-color-bg-surface)",
                        fontSize: "12px",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      <Copy size={13} />
                      {copiedTheme === cluster.theme ? "Copied" : "Copy PDP Patch"}
                    </button>
                    {data.platform === "SHOPIFY" && selectedProductId && (
                      <button
                        type="button"
                        onClick={() =>
                          fetcher.submit(
                            {
                              intent: "applyPdpPatch",
                              shopifyProductId: selectedProductId,
                              patchText: cluster.pdpPatchSuggestion,
                            },
                            { method: "POST" },
                          )
                        }
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "5px",
                          padding: "6px 10px",
                          borderRadius: "6px",
                          border: "none",
                          background: "var(--p-color-text)",
                          color: "var(--p-color-bg-surface)",
                          fontSize: "12px",
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        <Sparkles size={13} />
                        1-Click Apply Patch
                      </button>
                    )}
                  </div>
                </div>
                <p style={{ margin: "10px 0 8px", fontSize: "13px", color: "var(--p-color-text)", lineHeight: 1.5 }}>
                  <strong>Suggested Patch:</strong> {cluster.pdpPatchSuggestion}
                </p>
                {cluster.sampleQuestions.length > 0 && (
                  <div className="gimik-inset-panel" style={{ padding: "8px 12px", fontSize: "12px", color: "var(--p-color-text-secondary)" }}>
                    <strong style={{ color: "var(--p-color-text)" }}>Sample shopper quotes:</strong>{" "}
                    {cluster.sampleQuestions.slice(0, 3).map((q) => `"${q}"`).join(" · ")}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
        );
        return data.isGrowthPlan ? clustersSection : (
          <GrowthUpsellPreview
            featureName="Objection Intelligence & 1-Click PDP Patch"
            roiSummary="Automatically cluster shopper objections across sizing, shipping, and fit, and patch product pages in 1 click."
            platform={data.platform}
            upgradeUrl={data.upgradeUrl}
          >
            {clustersSection}
          </GrowthUpsellPreview>
        );
      })()}
    </div>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
