import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Copy,
  Pin,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import prisma from "../db.server";
import {
  hashQuestion,
  normalizeQuestion,
  saveCachedAnswer,
} from "../services/cache.server";
import { buildObjectionReport } from "../services/objection-intelligence.server";
import { resolveAdminContext } from "../utils/admin-session.server";
import { recordAuditLog } from "../utils/audit.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const ctx = await resolveAdminContext(request);
  const { shop, platform } = ctx;
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [report, questionCount30d, deflectedCount30d, atcCount30d, orderAgg, products, impressionLogs] =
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
    ]);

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

  return {
    platform,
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
    clusters: report.clusters,
    products,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const ctx = await resolveAdminContext(request);
  const { shop, tenantId, admin } = ctx;
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "");

  if (intent === "pinObjection") {
    const question = String(formData.get("question") || "").trim();
    const answer = String(formData.get("answer") || "").trim();
    const productId = String(formData.get("shopifyProductId") || "STOREWIDE");
    if (!question || !answer) {
      return { ok: false, message: "Question and answer are required." };
    }
    const questionHash = hashQuestion(normalizeQuestion(question));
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
    return { ok: true, message: "Pinned objection as a live FAQ." };
  }

  if (intent === "applyPdpPatch") {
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
  background: "#ffffff",
  border: "1px solid #e2e8f0",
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

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      <div>
        <h1 style={{ margin: 0, fontSize: "22px", fontWeight: 700, color: "#0f172a" }}>
          Insights &amp; Objection Intelligence
        </h1>
        <p style={{ margin: "4px 0 0", fontSize: "13px", color: "#64748b" }}>
          30-day conversion funnel, ticket deflection savings, and multilingual shopper objection clusters.
        </p>
      </div>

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

      {/* Conversion Funnel */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
          gap: "12px",
        }}
      >
        <div style={cardStyle}>
          <div style={{ fontSize: "12px", color: "#64748b", fontWeight: 600 }}>Widget Views (30d)</div>
          <div style={{ fontSize: "24px", fontWeight: 700, marginTop: "6px" }}>
            {data.funnel.impressions.toLocaleString()}
          </div>
        </div>
        <div style={cardStyle}>
          <div style={{ fontSize: "12px", color: "#64748b", fontWeight: 600 }}>Questions Asked</div>
          <div style={{ fontSize: "24px", fontWeight: 700, marginTop: "6px" }}>
            {data.funnel.questions.toLocaleString()}
          </div>
        </div>
        <div style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "12px", color: "#64748b", fontWeight: 600 }}>
            <ShieldCheck size={14} color="#059669" />
            <span>Deflected Tickets</span>
          </div>
          <div style={{ fontSize: "24px", fontWeight: 700, marginTop: "6px" }}>
            {data.funnel.deflectedTickets.toLocaleString()}
          </div>
          <div style={{ fontSize: "11.5px", color: "#059669", marginTop: "2px" }}>
            ~${data.funnel.estimatedSupportSavedUsd.toLocaleString()} support saved
          </div>
        </div>
        <div style={cardStyle}>
          <div style={{ fontSize: "12px", color: "#64748b", fontWeight: 600 }}>Add-to-Cart Events</div>
          <div style={{ fontSize: "24px", fontWeight: 700, marginTop: "6px" }}>
            {data.funnel.atcEvents.toLocaleString()}
          </div>
        </div>
        <div style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "12px", color: "#64748b", fontWeight: 600 }}>
            <TrendingUp size={14} color="#0f172a" />
            <span>Attributed GMV</span>
          </div>
          <div style={{ fontSize: "24px", fontWeight: 700, marginTop: "6px" }}>
            ${data.funnel.attributedGmv.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div style={{ fontSize: "11.5px", color: "#64748b", marginTop: "2px" }}>
            {data.funnel.orders} orders
          </div>
        </div>
      </div>

      {/* Objection Clusters */}
      <section style={cardStyle}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginBottom: "14px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <BarChart3 size={16} />
            <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 600 }}>
              Objection Clusters ({data.analyzedQuestions} questions analyzed)
            </h2>
          </div>
          {data.products.length > 0 && (
            <label style={{ fontSize: "12.5px", display: "flex", alignItems: "center", gap: "6px" }}>
              <span>Target Product for Patch:</span>
              <select
                value={selectedProductId}
                onChange={(e) => setSelectedProductId(e.target.value)}
                style={{ padding: "5px 8px", borderRadius: "6px", border: "1px solid #d1d5db", fontSize: "12.5px" }}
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
          <p style={{ margin: 0, fontSize: "13px", color: "#64748b" }}>
            No shopper questions recorded in the last 14 days yet.
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            {data.clusters.map((cluster) => (
              <div
                key={cluster.theme}
                style={{
                  padding: "14px",
                  borderRadius: "8px",
                  border: "1px solid #e2e8f0",
                  background: "#f8fafc",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <AlertTriangle size={15} color="#d97706" />
                    <strong style={{ fontSize: "14px", textTransform: "capitalize" }}>
                      {cluster.theme.replace(/_/g, " ")}
                    </strong>
                    <span style={{ fontSize: "12px", color: "#64748b" }}>
                      {cluster.questionCount} questions · {cluster.fallbackCount} fallbacks · {cluster.negativeVoteCount} negative votes
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      onClick={() =>
                        fetcher.submit(
                          {
                            intent: "pinObjection",
                            shopifyProductId: selectedProductId || "STOREWIDE",
                            question: cluster.sampleQuestions[0] || cluster.theme,
                            answer: cluster.pdpPatchSuggestion,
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
                        border: "1px solid #d1d5db",
                        background: "#ffffff",
                        fontSize: "12px",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      <Pin size={13} />
                      Pin as FAQ
                    </button>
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
                        border: "1px solid #d1d5db",
                        background: "#ffffff",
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
                          background: "#0f172a",
                          color: "#ffffff",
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
                <p style={{ margin: "8px 0 6px", fontSize: "13px", color: "#334155" }}>
                  <strong>Suggested Patch:</strong> {cluster.pdpPatchSuggestion}
                </p>
                {cluster.sampleQuestions.length > 0 && (
                  <div style={{ fontSize: "12px", color: "#64748b" }}>
                    Samples: {cluster.sampleQuestions.slice(0, 3).map((q) => `"${q}"`).join(" · ")}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
