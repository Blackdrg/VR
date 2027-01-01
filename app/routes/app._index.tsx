import { useState } from "react";
import { WidgetStatusCard } from "../components/WidgetStatusCard";
import { AppButton, AppSelect, AppTextField, useShellMode } from "../components/ui/index";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Link, useFetcher, useLoaderData } from "react-router";

export const meta = () => [{ title: "Overview — Gimik AI" }];

export function HydrateFallback() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px", padding: "16px" }}>
      <div className="gimik-skeleton" style={{ height: "28px", width: "220px" }} />
      <div className="gimik-skeleton" style={{ height: "120px", width: "100%" }} />
    </div>
  );
}
import { boundary } from "@shopify/shopify-app-react-router/server";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  DollarSign,
  HelpCircle,
  IndianRupee,
  MessageSquare,
  Sparkles,
  ThumbsUp,
  Zap,
} from "lucide-react";
import {
  ActivityAreaChart,
  CacheHitRing,
  KpiSparkline,
  type ActivityPoint,
} from "../components/Charts";
import { OnboardingChecklist } from "../components/OnboardingChecklist";
import prisma from "../db.server";
import { buildObjectionReport } from "../services/objection-intelligence.server";
import {
  startBackgroundSync,
  syncPoliciesIfStale,
} from "../services/sync.server";
import { assertRole, resolveAdminContext } from "../utils/admin-session.server";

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
    answeredQuestionsCount,
    unansweredCount,
    unansweredTop,
    logs30d,
    ratedAll,
    orderAgg,
    attributedOrderCount,
    latestOrder,
    atcCount30d,
    storeConnCount,
    storefrontPingCount,
    objectionReport,
  ] = await Promise.all([
    prisma.productContext.count({ where: { shopId: shop.id } }),
    prisma.questionLog.count({ where: { shopId: shop.id } }),
    prisma.questionLog.count({
      where: { shopId: shop.id, wasFallback: false },
    }),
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
      select: { wasCacheHit: true, helpfulVote: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 5000,
    }),
    prisma.questionLog.findMany({
      where: { shopId: shop.id, helpfulVote: { not: null } },
      select: { helpfulVote: true },
      orderBy: { createdAt: "desc" },
      take: 5000,
    }),
    typeof prisma.orderAttribution?.groupBy === "function"
      ? prisma.orderAttribution.groupBy({
          by: ["currencyCode"],
          where: { shopId: shop.id, createdAt: { gte: thirtyDaysAgo } },
          _sum: { totalPrice: true },
        })
      : prisma.orderAttribution.aggregate({
          where: { shopId: shop.id, createdAt: { gte: thirtyDaysAgo } },
          _sum: { totalPrice: true },
        }),
    typeof prisma.orderAttribution?.count === "function"
      ? prisma.orderAttribution.count({ where: { shopId: shop.id } })
      : Promise.resolve(0),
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

  const lifetimePositive = ratedAll.filter((l) => l.helpfulVote === 1).length;
  const lifetimeHelpfulRating =
    ratedAll.length > 0
      ? Math.round((lifetimePositive / ratedAll.length) * 100)
      : null;
  const hasOrderWin = attributedOrderCount >= 1;
  const hasQualityWin =
    answeredQuestionsCount >= 20 &&
    lifetimeHelpfulRating !== null &&
    lifetimeHelpfulRating >= 85;
  const showReviewBanner =
    !shop.reviewDismissed && (hasOrderWin || hasQualityWin);
  const reviewWinReason = hasOrderWin
    ? `${attributedOrderCount} attributed order${attributedOrderCount === 1 ? "" : "s"}`
    : `${answeredQuestionsCount} answered questions with ${lifetimeHelpfulRating}% helpful rating`;
  const shopifyReviewUrl =
    process.env.SHOPIFY_APP_STORE_URL ||
    "https://apps.shopify.com/gimik-ai#modal-show=WriteReviewModal";

  // Build 14-day activity series for ActivityAreaChart & KPI sparklines
  const dayBuckets = new Map<string, { total: number; cached: number }>();
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
    const key = d.toISOString().slice(0, 10);
    dayBuckets.set(key, { total: 0, cached: 0 });
  }
  for (const log of logs30d) {
    const key = log.createdAt.toISOString().slice(0, 10);
    const bucket = dayBuckets.get(key);
    if (bucket) {
      bucket.total += 1;
      if (log.wasCacheHit) bucket.cached += 1;
    }
  }
  const activitySeries: ActivityPoint[] = Array.from(dayBuckets.entries()).map(
    ([iso, counts]) => ({
      label: iso.slice(5),
      total: counts.total,
      cached: counts.cached,
    }),
  );

  const currency = latestOrder?.currencyCode || "USD";
  const attributedGmv = Array.isArray(orderAgg)
    ? Number(
        orderAgg.find((g) => g.currencyCode === currency)?._sum?.totalPrice ?? 0,
      )
    : Number(orderAgg._sum?.totalPrice ?? 0);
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
    activitySeries,
    widgetLive: Boolean(shop.widgetConfig?.isEnabled ?? true),
    unansweredCount,
    showReviewBanner,
    reviewWinReason,
    shopifyReviewUrl,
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
  assertRole(ctx, ["OWNER", "ADMIN"]);
  const formData = await request.formData().catch(() => null);
  if (formData?.get("intent") === "dismissReview") {
    await prisma.shop.update({
      where: { id: ctx.shop.id },
      data: { reviewDismissed: true },
    });
    return { synced: false, reviewDismissed: true, message: "" };
  }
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
  background: "var(--p-color-bg-surface)",
  border: "1px solid var(--p-color-border)",
  borderRadius: "10px",
  padding: "16px",
};

export default function OverviewPage() {
  const shellMode = useShellMode();
  const data = useLoaderData<typeof loader>();
  const syncFetcher = useFetcher<typeof action>();
  const reviewFetcher = useFetcher<typeof action>();
  const isSyncing = syncFetcher.state !== "idle";
  const [reviewDismissedLocal, setReviewDismissedLocal] = useState(false);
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
      {/* Top Hero Command Strip */}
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
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <h1 style={{ margin: 0, fontSize: "22px", fontWeight: 700, color: "var(--p-color-text)", letterSpacing: "-0.015em" }}>
              Overview
            </h1>
            <span className={`gimik-pill-badge ${
              !data.onboarding.storeConnected || !data.onboarding.catalogSynced
                ? "is-warn"
                : !data.widgetLive
                  ? "is-warn"
                  : !data.onboarding.storefrontPingVerified
                    ? "is-warn"
                    : "is-success"
            }`}>
              {data.widgetLive && data.onboarding.storeConnected && data.onboarding.catalogSynced && data.onboarding.storefrontPingVerified && (
                <span className="gimik-live-dot" />
              )}
              {!data.onboarding.storeConnected || !data.onboarding.catalogSynced
                ? "Setup needed"
                : !data.widgetLive
                  ? "Paused"
                  : !data.onboarding.storefrontPingVerified
                    ? "Ready to install"
                    : "Live"}
            </span>
          </div>
          <p style={{ margin: "4px 0 0", fontSize: "13px", color: "var(--p-color-text-secondary)" }}>
            PDP Conversion &amp; Return-Prevention Engine · 30-day Q&amp;A performance, cache efficiency, and shopper objection insights.
          </p>
        </div>
        <WidgetStatusCard
          shell={shellMode}
          isShopify={data.platform === "SHOPIFY"}
        />
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          {data.platform === "SHOPIFY" && (
            <AppButton
              shell={shellMode}
              variant="secondary"
              disabled={isSyncing}
              onClick={() => syncFetcher.submit({}, { method: "POST" })}
            >
              {isSyncing ? "Syncing..." : "Sync Catalog & Policies"}
            </AppButton>
          )}
          <Link to="/app/ai" className="gimik-btn-primary">
            <Sparkles size={14} />
            Open AI Studio
          </Link>
        </div>
      </div>

      {data.showReviewBanner && !reviewDismissedLocal && (
        <div
          role="region"
          aria-label="Shopify App Store review milestone"
          style={{
            padding: "14px 16px",
            borderRadius: "10px",
            background: "linear-gradient(135deg, var(--p-color-bg-surface-info) 0%, var(--p-color-bg-surface-secondary) 100%)",
            border: "1px solid var(--p-color-border-info)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "12px",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
            <div style={{ fontSize: "14px", fontWeight: 700, color: "var(--p-color-text)" }}>
              Milestone unlocked: {data.reviewWinReason}
            </div>
            <div style={{ fontSize: "13px", color: "var(--p-color-text)" }}>
              Gimik AI is already converting shoppers on your product pages. Mind sharing a quick 5-star review?
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <a
              href={data.shopifyReviewUrl}
              target="_blank"
              rel="noreferrer"
              onClick={() => {
                setReviewDismissedLocal(true);
                reviewFetcher.submit({ intent: "dismissReview" }, { method: "POST" });
              }}
              className="gimik-btn-primary"
              style={{ textDecoration: "none" }}
            >
              Leave a 5-Star Review →
            </a>
            <button
              type="button"
              onClick={() => {
                setReviewDismissedLocal(true);
                reviewFetcher.submit({ intent: "dismissReview" }, { method: "POST" });
              }}
              className="gimik-btn-secondary"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {syncFetcher.data?.message && (
        <div
          style={{
            padding: "10px 14px",
            borderRadius: "8px",
            background: "var(--p-color-bg-surface-success)",
            border: "1px solid var(--p-color-border-success)",
            color: "var(--p-color-text-success)",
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

      {/* 4-Card KPI Strip with Sparklines & Rings */}
      <div className="gimik-kpi-4col">
        <div className="gimik-card-elevated gimik-card-hover">
          <div className="gimik-kpi-label">
            <MessageSquare size={14} color="var(--p-color-bg-fill-brand)" />
            <span>Questions (30d)</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: "8px" }}>
            <div>
              <div className="gimik-kpi-value">{data.total30d.toLocaleString()}</div>
              <div className="gimik-kpi-sub">{data.atcCount30d} add-to-cart events</div>
            </div>
            <KpiSparkline id="kpi-q" color="var(--p-color-bg-fill-brand)" data={data.activitySeries.map((p) => p.total)} />
          </div>
        </div>

        <div className="gimik-card-elevated gimik-card-hover">
          <div className="gimik-kpi-label">
            <Zap size={14} color="var(--p-color-text)" />
            <span>Cache Hit Rate</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: "8px" }}>
            <div>
              <div className="gimik-kpi-value">{data.cacheHitRate}%</div>
              <div className="gimik-kpi-sub">Instant $0 cached replies</div>
            </div>
            <CacheHitRing percent={data.cacheHitRate} color="var(--p-color-text)" />
          </div>
        </div>

        {data.platform === "SHOPIFY" && (
        <div className="gimik-card-elevated gimik-card-hover">
          <div className="gimik-kpi-label">
            {data.currency === "INR" ? <IndianRupee size={14} color="var(--p-color-bg-fill-brand)" /> : <DollarSign size={14} color="var(--p-color-bg-fill-brand)" />}
            <span>Estimated Attributed GMV (30d)</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: "8px" }}>
            <div>
              <div className="gimik-kpi-value">
                {data.currency} {data.attributedGmv.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
              <div className="gimik-kpi-sub">Estimate from session-matched Q&amp;A orders ({data.currency}). Support savings assume $4.50/deflected ticket.</div>
            </div>
            <KpiSparkline id="kpi-gmv" color="var(--p-color-bg-fill-brand)" data={[0, 0, 1, 1, 2, data.atcCount30d]} />
          </div>
        </div>
        )}

        <div className="gimik-card-elevated gimik-card-hover">
          <div className="gimik-kpi-label">
            <ThumbsUp size={14} color="var(--p-color-bg-fill-brand)" />
            <span>Helpful Rating</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: "8px" }}>
            <div>
              <div className="gimik-kpi-value">
                {data.helpfulRating === null ? "—" : `${data.helpfulRating}%`}
              </div>
              <div className="gimik-kpi-sub">Shopper thumbs-up ratio</div>
            </div>
            <CacheHitRing percent={data.helpfulRating ?? 0} color="var(--p-color-bg-fill-brand)" />
          </div>
        </div>
      </div>

      {/* Signature AI Spotlight Card ("Try Your Live AI") */}
      <section className="gimik-ai-spotlight" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <span style={{ width: "26px", height: "26px", borderRadius: "7px", background: "var(--p-color-bg-fill-brand)", color: "var(--p-color-bg-surface)", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
              <Sparkles size={14} />
            </span>
            <h2 style={{ margin: 0, fontSize: "15.5px", fontWeight: 700, color: "var(--p-color-text)" }}>
              Try Your Live AI
            </h2>
            <span className="gimik-pill-badge is-indigo">Instant Simulator</span>
          </div>
          <Link
            to="/app/ai"
            style={{ fontSize: "12.5px", fontWeight: 600, color: "var(--p-color-bg-fill-brand)", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "4px" }}
          >
            Open Full AI Studio <ArrowUpRight size={14} />
          </Link>
        </div>
        <form onSubmit={runQuickAsk} style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "flex-end" }}>
          <div style={{ minWidth: "200px" }}>
            <AppSelect
              shell={shellMode}
              label="Product context"
              value={quickProductId}
              onChange={(val) => setQuickProductId(val)}
              options={
                data.products.length === 0
                  ? [{ label: "Storewide Context", value: "" }]
                  : data.products.map((p) => ({ label: p.title, value: p.id }))
              }
            />
          </div>
          <div style={{ flex: 1, minWidth: "220px" }}>
            <AppTextField
              shell={shellMode}
              label="Shopper question"
              value={quickQuestion}
              onChange={(val) => setQuickQuestion(val)}
              placeholder="Ask a shopper question (e.g. Is this jacket waterproof?)..."
            />
          </div>
          <AppButton
            shell={shellMode}
            type="submit"
            variant="primary"
            disabled={quickLoading || !quickQuestion.trim()}
          >
            {quickLoading ? "Testing..." : "Ask AI"}
          </AppButton>
        </form>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
          {["Is this jacket waterproof?", "What is the return policy?", "Does it run true to size?"].map((sample) => (
            <AppButton
              key={sample}
              shell={shellMode}
              variant="secondary"
              onClick={() => setQuickQuestion(sample)}
            >
              {sample}
            </AppButton>
          ))}
        </div>
        {quickResult && (
          <div style={{ background: "var(--p-color-bg-surface)", border: "1px solid rgba(99, 102, 241, 0.2)", borderRadius: "10px", padding: "12px 14px", display: "flex", flexDirection: "column", gap: "6px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
              <span className={`gimik-pill-badge ${quickResult.model === "CACHE_HIT" ? "is-success" : "is-indigo"}`}>
                {quickResult.model}
              </span>
              <span style={{ fontSize: "11.5px", color: "var(--p-color-text-secondary)", fontVariantNumeric: "tabular-nums" }}>
                {quickResult.latencyMs} ms
              </span>
            </div>
            <p style={{ margin: 0, fontSize: "13.5px", color: "var(--p-color-text)", lineHeight: 1.55 }}>
              {quickResult.reply}
            </p>
          </div>
        )}
      </section>

      {/* 2-Column Analytics & Action Grid */}
      <div className="gimik-overview-grid">
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <section className="gimik-card-elevated">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
              <div>
                <h2 style={{ margin: 0, fontSize: "15.5px", fontWeight: 700, color: "var(--p-color-text)" }}>
                  AI Traffic &amp; Cache Efficiency (14d)
                </h2>
                <p style={{ margin: "2px 0 0", fontSize: "12px", color: "var(--p-color-text-secondary)" }}>
                  Daily shopper questions vs. zero-cost instant cache hits
                </p>
              </div>
            </div>
            <ActivityAreaChart points={data.activitySeries} />
          </section>

          <OnboardingChecklist state={data.onboarding} />
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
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
              <HelpCircle size={16} color="var(--p-color-text-warning)" />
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
                color: "var(--p-color-text)",
                textDecoration: "none",
                whiteSpace: "nowrap",
                flexShrink: 0,
              }}
            >
              Open Inbox <ArrowUpRight size={14} />
            </Link>
          </div>
          {data.unansweredTop.length === 0 ? (
            <p style={{ margin: 0, fontSize: "13px", color: "var(--p-color-text-secondary)" }}>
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
                    background: "var(--p-color-bg-surface-secondary)",
                    border: "1px solid var(--p-color-bg-surface-secondary)",
                  }}
                >
                  <div style={{ fontSize: "13.5px", fontWeight: 500, color: "var(--p-color-text)" }}>
                    {q.questionText}
                  </div>
                  <div style={{ fontSize: "12px", color: "var(--p-color-text-secondary)", marginTop: "3px" }}>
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
              <AlertTriangle size={16} color="var(--p-color-text)" />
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
                color: "var(--p-color-text)",
                textDecoration: "none",
                whiteSpace: "nowrap",
                flexShrink: 0,
              }}
            >
              View Insights <ArrowUpRight size={14} />
            </Link>
          </div>
          {!data.topObjection ? (
            <p style={{ margin: 0, fontSize: "13px", color: "var(--p-color-text-secondary)" }}>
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
                    background: "var(--p-color-bg-surface-warning)",
                    color: "var(--p-color-text-warning)",
                  }}
                >
                  {data.topObjection.theme
                    .replace(/[-_]/g, " ")
                    .replace(/\b\w/g, (c) => c.toUpperCase())}
                </span>
                <span style={{ fontSize: "12.5px", color: "var(--p-color-text-secondary)" }}>
                  {data.topObjection.questionCount} questions ({data.topObjection.fallbackCount} fallbacks)
                </span>
              </div>
              <p style={{ margin: 0, fontSize: "13px", color: "var(--p-color-text)", lineHeight: 1.5 }}>
                <strong>Recommended PDP Patch:</strong> {data.topObjection.pdpPatchSuggestion}
              </p>
            </div>
          )}
        </section>
        </div>
      </div>
    </div>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
