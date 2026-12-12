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
  MessageSquare,
  RefreshCw,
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
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 210px), 1fr))",
          gap: "14px",
        }}
      >
        <div style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12.5px", color: "#64748b", fontWeight: 600 }}>
            <MessageSquare size={14} />
            <span>Questions (30d)</span>
          </div>
          <div style={{ fontSize: "26px", fontWeight: 700, marginTop: "8px", color: "#0f172a" }}>
            {data.total30d.toLocaleString()}
          </div>
          <div style={{ fontSize: "12px", color: "#64748b", marginTop: "4px" }}>
            {data.atcCount30d} add-to-cart events
          </div>
        </div>

        <div style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12.5px", color: "#64748b", fontWeight: 600 }}>
            <Zap size={14} />
            <span>Cache Hit Rate</span>
          </div>
          <div style={{ fontSize: "26px", fontWeight: 700, marginTop: "8px", color: "#0f172a" }}>
            {data.cacheHitRate}%
          </div>
          <div style={{ fontSize: "12px", color: "#64748b", marginTop: "4px" }}>
            Instant $0 cached replies
          </div>
        </div>

        <div style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12.5px", color: "#64748b", fontWeight: 600 }}>
            {data.currency === "INR" ? <IndianRupee size={14} /> : <DollarSign size={14} />}
            <span>Attributed GMV (30d)</span>
          </div>
          <div style={{ fontSize: "26px", fontWeight: 700, marginTop: "8px", color: "#0f172a" }}>
            {data.currency === "INR" ? "₹" : "$"}
            {data.attributedGmv.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div style={{ fontSize: "12px", color: "#64748b", marginTop: "4px" }}>
            Revenue from Q&amp;A-assisted orders
          </div>
        </div>

        <div style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12.5px", color: "#64748b", fontWeight: 600 }}>
            <ThumbsUp size={14} />
            <span>Helpful Rating</span>
          </div>
          <div style={{ fontSize: "26px", fontWeight: 700, marginTop: "8px", color: "#0f172a" }}>
            {data.helpfulRating === null ? "—" : `${data.helpfulRating}%`}
          </div>
          <div style={{ fontSize: "12px", color: "#64748b", marginTop: "4px" }}>
            Shopper thumbs-up ratio
          </div>
        </div>
      </div>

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
                  {data.topObjection.theme.replace(/_/g, " ")}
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
