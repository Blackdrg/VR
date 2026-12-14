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
  ArrowUpRight,
  CheckCircle2,
  DollarSign,
  HelpCircle,
  IndianRupee,
  Loader2,
  MessageSquare,
  Play,
  RefreshCw,
  Sparkles,
  ThumbsUp,
  Zap,
} from "lucide-react";
import { OnboardingChecklist } from "../components/OnboardingChecklist";
import prisma from "../db.server";
import { buildObjectionReport } from "../services/objection-intelligence.server";
import {
  startBackgroundSync,
  syncPoliciesIfStale,
} from "../services/sync.server";
import { resolveAdminContext } from "../utils/admin-session.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const ctx = await resolveAdminContext(request);
  const { shop, admin, platform, tenantId } = ctx;

  if (admin) {
    syncPoliciesIfStale(admin, ctx.shopDomain).catch((err) => {
      console.warn("Policy reconciliation skipped:", err);
    });
  }

  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [
    productCount,
    totalQuestionsCount,
    unansweredCount,
    unansweredTop,
    logs30d,
    orderAgg,
    latestOrder,
    atcCount30d,
    storeConnCount,
    storefrontPingCount,
    objectionReport,
  ] = await Promise.all([
    prisma.productContext.count({ where: { shopId: shop.id } }),
    prisma.questionLog.count({ where: { shopId: shop.id } }),
    prisma.questionLog.count({
      where: { shopId: shop.id, wasFallback: true },
    }),
    prisma.questionLog.findMany({
      where: { shopId: shop.id, wasFallback: true },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        id: true,
        questionText: true,
        productTitle: true,
        createdAt: true,
      },
    }),
    prisma.questionLog.findMany({
      where: { shopId: shop.id, createdAt: { gte: thirtyDaysAgo } },
      select: { wasCacheHit: true, helpfulVote: true },
    }),
    prisma.orderAttribution.aggregate({
      where: { shopId: shop.id, createdAt: { gte: thirtyDaysAgo } },
      _sum: { totalPrice: true },
    }),
    prisma.orderAttribution.findFirst({
      where: { shopId: shop.id },
      orderBy: { createdAt: "desc" },
      select: { currencyCode: true },
    }),
    prisma.atcEvent.count({
      where: { shopId: shop.id, createdAt: { gte: thirtyDaysAgo } },
    }),
    prisma.storeConnection.count({ where: { tenantId } }),
    typeof prisma.auditLog?.count === "function"
      ? prisma.auditLog.count({
          where: {
            OR: [{ tenantId }, { shopId: shop.id }],
            action: { in: ["WIDGET_IMPRESSION_BATCH", "STOREFRONT_PING_VERIFIED"] },
          },
        })
      : Promise.resolve(0),
    buildObjectionReport(shop.id, 14),
  ]);

  const total30d = logs30d.length;
  const cacheHits = logs30d.filter((l) => l.wasCacheHit).length;
  const cacheHitRate =
    total30d > 0 ? Math.round((cacheHits / total30d) * 100) : 0;

  const rated = logs30d.filter((l) => l.helpfulVote !== null);
  const positive = rated.filter((l) => l.helpfulVote === 1).length;
  const helpfulRating =
    rated.length > 0 ? Math.round((positive / rated.length) * 100) : null;

  const attributedGmv = Number(orderAgg._sum?.totalPrice ?? 0);
  const currency = latestOrder?.currencyCode || "USD";
  const apiKey = process.env.SHOPIFY_API_KEY || "";
  const themeEditorUrl =
    platform === "SHOPIFY"
      ? `https://${ctx.shopDomain}/admin/themes/current/editor?template=product&addAppBlockId=${apiKey}/faq-box&target=mainSection`
      : undefined;
  const floatingLauncherUrl =
    platform === "SHOPIFY"
      ? `https://${ctx.shopDomain}/admin/themes/current/editor?context=apps&activateAppId=${apiKey}/floating-launcher`
      : undefined;

  return {
    platform,
    shopDomain: ctx.shopDomain,
    syncStatus: shop.syncStatus,
    lastSyncedAt: shop.lastSyncedAt?.toISOString() ?? null,
    total30d,
    cacheHitRate,
    attributedGmv,
    currency,
    atcCount30d,
    helpfulRating,
    unansweredCount,
    unansweredTop: unansweredTop.map((q) => ({
      ...q,
      createdAt: q.createdAt.toISOString(),
    })),
    topObjection: objectionReport.clusters[0] ?? null,
    onboarding: {
      storeConnected: storeConnCount > 0 || platform === "SHOPIFY",
      catalogSynced: productCount > 0,
      widgetEnabled: Boolean(shop.widgetConfig?.isEnabled ?? true),
      testedFirstQuestion: totalQuestionsCount > 0,
      storefrontPingVerified: storefrontPingCount > 0,
      themeEditorUrl,
      floatingLauncherUrl,
    },
    products: await prisma.productContext.findMany({
      where: { shopId: shop.id },
      take: 15,
      select: { id: true, title: true },
    }),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const ctx = await resolveAdminContext(request);
  if (!ctx.admin) {
    return { synced: false, message: "Sync from Knowledge & AI for standalone stores." };
  }
  const result = await startBackgroundSync(ctx.admin, ctx.shopDomain);
  return {
    synced: true,
    message: result.started
      ? "Catalog & policy sync started in background."
      : "Sync is already in progress.",
  };
};

const cardStyle: React.CSSProperties = {
  background: "#ffffff",
  border: "1px solid #e2e8f0",
  borderRadius: "10px",
  padding: "16px",
};

export default function OverviewPage() {
  const data = useLoaderData<typeof loader>();
  const syncFetcher = useFetcher<typeof action>();
  const isSyncing = syncFetcher.state !== "idle";
  const [quickProductId, setQuickProductId] = useState(data.products[0]?.id ?? "");
  const [quickQuestion, setQuickQuestion] = useState("");
  const [quickLoading, setQuickLoading] = useState(false);
  const [quickResult, setQuickResult] = useState<{
    reply: string;
    model: string;
    latencyMs: number;
  } | null>(null);

  const runQuickAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickQuestion.trim() || quickLoading) return;
    setQuickLoading(true);
    try {
      const fd = new FormData();
      fd.set("intent", "testSandbox");
      fd.set("productId", quickProductId);
      fd.set("question", quickQuestion.trim());
      const res = await fetch("/api/admin/sandbox", {
        method: "POST",
        headers: { Accept: "application/json" },
        body: fd,
      });
      const json = (await res.json()) as {
        ok?: boolean;
        sandboxReply?: string;
        sandboxModel?: string;
        sandboxLatencyMs?: number;
      };
      if (json.ok && json.sandboxReply) {
        setQuickResult({
          reply: json.sandboxReply,
          model: json.sandboxModel || "AI",
          latencyMs: json.sandboxLatencyMs ?? 0,
        });
      }
    } finally {
      setQuickLoading(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: "22px", fontWeight: 700, color: "#0f172a" }}>
            Overview
          </h1>
          <p style={{ margin: "4px 0 0", fontSize: "13px", color: "#64748b" }}>
            30-day storefront Q&amp;A performance and items needing your attention.
          </p>
        </div>
        {data.platform === "SHOPIFY" && (
          <button
            type="button"
            disabled={isSyncing}
            onClick={() => syncFetcher.submit({}, { method: "POST" })}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              padding: "9px 14px",
              borderRadius: "8px",
              border: "none",
              background: "#0f172a",
              color: "#ffffff",
              fontSize: "13px",
              fontWeight: 600,
              cursor: isSyncing ? "wait" : "pointer",
            }}
          >
            <RefreshCw size={14} />
            {isSyncing ? "Syncing..." : "Sync Catalog & Policies"}
          </button>
        )}
      </div>

      {syncFetcher.data?.message && (
        <div
          style={{
            padding: "10px 14px",
            borderRadius: "8px",
            background: "#f0fdf4",
            border: "1px solid #bbf7d0",
            color: "#166534",
            fontSize: "13px",
            display: "flex",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <CheckCircle2 size={15} />
          <span>{syncFetcher.data.message}</span>
        </div>
      )}

      {/* 4-Card KPI Strip */}
      <div className="gimik-kpi-4col">
        <div className="gimik-card-elevated">
          <div className="gimik-kpi-label">
            <MessageSquare size={14} />
            <span>Questions (30d)</span>
          </div>
          <div className="gimik-kpi-value">
            {data.total30d.toLocaleString()}
          </div>
          <div className="gimik-kpi-sub">
            {data.atcCount30d} add-to-cart events
          </div>
        </div>

        <div className="gimik-card-elevated">
          <div className="gimik-kpi-label">
            <Zap size={14} />
            <span>Cache Hit Rate</span>
          </div>
          <div className="gimik-kpi-value">
            {data.cacheHitRate}%
          </div>
          <div className="gimik-kpi-sub">
            Instant $0 cached replies
          </div>
        </div>

        <div className="gimik-card-elevated">
          <div className="gimik-kpi-label">
            {data.currency === "INR" ? <IndianRupee size={14} /> : <DollarSign size={14} />}
            <span>Attributed GMV (30d)</span>
          </div>
          <div className="gimik-kpi-value">
            {data.currency === "INR" ? "₹" : "$"}
            {data.attributedGmv.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="gimik-kpi-sub">
            Revenue from Q&amp;A-assisted orders
          </div>
        </div>

        <div className="gimik-card-elevated">
          <div className="gimik-kpi-label">
            <ThumbsUp size={14} />
            <span>Helpful Rating</span>
          </div>
          <div className="gimik-kpi-value">
            {data.helpfulRating === null ? "—" : `${data.helpfulRating}%`}
          </div>
          <div className="gimik-kpi-sub">
            Shopper thumbs-up ratio
          </div>
        </div>
      </div>

      {/* Hero "Try Your Live AI" Quick-Ask Bar */}
      <section className="gimik-card-elevated" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <Sparkles size={16} color="#0f766e" />
            <h2 style={{ margin: 0, fontSize: "15px", fontWeight: 700 }}>
              Try Your Live AI
            </h2>
          </div>
          <Link
            to="/app/ai"
            style={{ fontSize: "12.5px", fontWeight: 600, color: "#0f766e", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "4px" }}
          >
            Open Full AI Studio <ArrowUpRight size={14} />
          </Link>
        </div>
        <form onSubmit={runQuickAsk} style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <select
            value={quickProductId}
            onChange={(e) => setQuickProductId(e.target.value)}
            aria-label="Select product for quick ask"
            style={{
              padding: "9px 10px",
              borderRadius: "8px",
              border: "1px solid #d1d5db",
              background: "#ffffff",
              fontSize: "13px",
              minWidth: "180px",
            }}
          >
            {data.products.length === 0 ? (
              <option value="">Storewide Context</option>
            ) : (
              data.products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))
            )}
          </select>
          <input
            type="text"
            value={quickQuestion}
            onChange={(e) => setQuickQuestion(e.target.value)}
            placeholder="Ask a shopper question (e.g. Is this jacket waterproof?)..."
            maxLength={500}
            style={{
              flex: 1,
              minWidth: "220px",
              padding: "9px 12px",
              borderRadius: "8px",
              border: "1px solid #d1d5db",
              fontSize: "13px",
            }}
          />
          <button
            type="submit"
            disabled={quickLoading || !quickQuestion.trim()}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "9px 16px",
              borderRadius: "8px",
              border: "none",
              background: "#0f766e",
              color: "#ffffff",
              fontSize: "13px",
              fontWeight: 600,
              cursor: quickLoading ? "wait" : "pointer",
              opacity: quickLoading || !quickQuestion.trim() ? 0.65 : 1,
              whiteSpace: "nowrap",
            }}
          >
            {quickLoading ? <Loader2 size={14} className="gimik-spin" /> : <Play size={14} />}
            {quickLoading ? "Testing..." : "Ask AI"}
          </button>
        </form>
        {quickResult && (
          <div className="gimik-inset-panel" style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
              <span className={`gimik-pill-badge ${quickResult.model === "CACHE_HIT" ? "is-success" : "is-neutral"}`}>
                {quickResult.model}
              </span>
              <span style={{ fontSize: "11.5px", color: "#64748b", fontVariantNumeric: "tabular-nums" }}>
                {quickResult.latencyMs} ms
              </span>
            </div>
            <p style={{ margin: 0, fontSize: "13px", color: "#0f172a", lineHeight: 1.5 }}>
              {quickResult.reply}
            </p>
          </div>
        )}
      </section>

      {/* Collapsible Launch Checklist */}
      <OnboardingChecklist state={data.onboarding} />

      {/* Needs Attention Queue */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))",
          gap: "16px",
        }}
      >
        <section style={cardStyle}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "12px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <HelpCircle size={16} color="#d97706" />
              <h2 style={{ margin: 0, fontSize: "15px", fontWeight: 600 }}>
                Needs Attention ({data.unansweredCount} Unanswered)
              </h2>
            </div>
            <Link
              to="/app/inbox?tab=unanswered"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
                fontSize: "12.5px",
                fontWeight: 600,
                color: "#0f172a",
                textDecoration: "none",
                whiteSpace: "nowrap",
                flexShrink: 0,
              }}
            >
              Open Inbox <ArrowUpRight size={14} />
            </Link>
          </div>
          {data.unansweredTop.length === 0 ? (
            <p style={{ margin: 0, fontSize: "13px", color: "#64748b" }}>
              All shopper questions have grounded answers. Nice work!
            </p>
          ) : (
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: "8px" }}>
              {data.unansweredTop.map((q) => (
                <li
                  key={q.id}
                  style={{
                    padding: "10px",
                    borderRadius: "8px",
                    background: "#f8fafc",
                    border: "1px solid #f1f5f9",
                  }}
                >
                  <div style={{ fontSize: "13.5px", fontWeight: 500, color: "#0f172a" }}>
                    {q.questionText}
                  </div>
                  <div style={{ fontSize: "12px", color: "#64748b", marginTop: "3px" }}>
                    {q.productTitle || "Storewide"}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section style={cardStyle}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "12px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <AlertTriangle size={16} color="#0f172a" />
              <h2 style={{ margin: 0, fontSize: "15px", fontWeight: 600 }}>
                Top Shopper Objection (14d)
              </h2>
            </div>
            <Link
              to="/app/insights"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
                fontSize: "12.5px",
                fontWeight: 600,
                color: "#0f172a",
                textDecoration: "none",
                whiteSpace: "nowrap",
                flexShrink: 0,
              }}
            >
              View Insights <ArrowUpRight size={14} />
            </Link>
          </div>
          {!data.topObjection ? (
            <p style={{ margin: 0, fontSize: "13px", color: "#64748b" }}>
              Not enough questions yet to cluster objections.
            </p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span
                  style={{
                    fontSize: "12px",
                    fontWeight: 600,
                    padding: "2px 8px",
                    borderRadius: "999px",
                    background: "#fef3c7",
                    color: "#92400e",
                  }}
                >
                  {data.topObjection.theme
                    .replace(/[-_]/g, " ")
                    .replace(/\b\w/g, (c) => c.toUpperCase())}
                </span>
                <span style={{ fontSize: "12.5px", color: "#64748b" }}>
                  {data.topObjection.questionCount} questions ({data.topObjection.fallbackCount} fallbacks)
                </span>
              </div>
              <p style={{ margin: 0, fontSize: "13px", color: "#334155", lineHeight: 1.5 }}>
                <strong>Recommended PDP Patch:</strong> {data.topObjection.pdpPatchSuggestion}
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
