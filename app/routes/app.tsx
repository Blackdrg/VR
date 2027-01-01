import { useEffect, useState } from "react";
import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import {
  Form,
  Link,
  Outlet,
  redirect,
  useLoaderData,
  useLocation,
  useRouteError,
} from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Bot,
  Clock,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  Palette,
  Settings,
  Sparkles,
  Store,
  X,
} from "lucide-react";

import { TestAiDrawer } from "../components/TestAiDrawer";

import prisma from "../db.server";
import { requireDashboardAuth } from "../services/auth.server";
import {
  getCapForPlan,
  getManagedPricingUrl,
  syncShopSubscription,
} from "../services/billing.server";
import { authenticate } from "../shopify.server";
import { SESSION_COOKIE_NAME } from "../utils/auth-context.server";
import "../styles/gimik-admin.css";

function computeEffectiveStatus(
  planTier: string | null | undefined,
  subscriptionStatus: string | null | undefined,
): string {
  const tier = (planTier || "").toUpperCase();
  const status = (subscriptionStatus || "").toUpperCase();
  if (tier === "FREE" || tier === "PAUSED" || status === "PAUSED" || status === "CANCELED") {
    return "PAUSED";
  }
  if (status === "TRIALING" || status === "ACTIVE" || status === "PAST_DUE" || status === "CACHE_ONLY") {
    return status;
  }
  return tier === "PRO" || tier === "GROWTH" || tier === "ENTERPRISE" ? "ACTIVE" : "PAUSED";
}

function computeTrialDaysLeft(
  status: string,
  graceEndsAt: Date | null | undefined,
): number | null {
  if (status !== "TRIALING" || !graceEndsAt) return null;
  return Math.max(0, Math.ceil((graceEndsAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000)));
}

async function getOverdueDataRequestCount(tenantId: string | null | undefined): Promise<number> {
  if (!tenantId || typeof prisma.auditLog?.findMany !== "function") return 0;
  const logs = await prisma.auditLog
    .findMany({
      where: { tenantId, action: "CUSTOMERS_DATA_REQUEST" },
      orderBy: { createdAt: "desc" },
      take: 20,
    })
    .catch(() => []);
  const now = Date.now();
  return logs.filter((r) => {
    if (!r.metadataJson) return false;
    try {
      const m = JSON.parse(r.metadataJson);
      const status = m?.status || "PENDING";
      const dueAt = m?.dueAt ? new Date(m.dueAt).getTime() : NaN;
      return status === "PENDING" && Number.isFinite(dueAt) && dueAt < now;
    } catch {
      return false;
    }
  }).length;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  const cookie = request.headers.get("Cookie") || "";
  const hasStandaloneCookie = cookie.includes(`${SESSION_COOKIE_NAME}=`);
  const hasShopifyHint =
    url.searchParams.has("shop") ||
    url.searchParams.has("id_token") ||
    url.searchParams.has("embedded") ||
    url.searchParams.has("host") ||
    request.headers.get("Sec-Fetch-Dest") === "iframe" ||
    Boolean(request.headers.get("Authorization")?.startsWith("Bearer "));

  if (hasStandaloneCookie && !hasShopifyHint) {
    const auth = await requireDashboardAuth(request);
    const tenant = await prisma.tenant.findUnique({
      where: { id: auth.tenantId },
      include: { shop: true },
    });
    const unansweredCount = tenant?.shop
      ? await prisma.questionLog.count({
          where: { shopId: tenant.shop.id, wasFallback: true },
        })
      : 0;
    const rawPlanTier = tenant?.planTier || tenant?.shop?.planTier || "PAUSED";
    const subscriptionStatus = computeEffectiveStatus(
      rawPlanTier,
      tenant?.subscriptionStatus,
    );
    const trialDaysLeft = computeTrialDaysLeft(
      subscriptionStatus,
      tenant?.graceEndsAt,
    );
    const resolvedCap =
      rawPlanTier === "FREE" || rawPlanTier === "PAUSED"
        ? 0
        : Math.max(
            tenant?.monthlyQuestionCap ?? 0,
            tenant?.shop?.monthlyQuestionCap ?? 0,
            getCapForPlan(rawPlanTier),
          );
    const overdueDataRequestCount =
      auth.role === "OWNER" ? await getOverdueDataRequestCount(auth.tenantId) : 0;
    return {
      apiKey: "",
      platform: auth.platform,
      storeName: tenant?.name || tenant?.shop?.shopDomain || "Store",
      planTier: rawPlanTier === "FREE" ? "PAUSED" : rawPlanTier,
      creditsUsed: tenant?.monthlyQuestionsUsed ?? tenant?.shop?.monthlyQuestionsUsed ?? 0,
      creditsCap: resolvedCap,
      unansweredCount,
      subscriptionStatus,
      trialDaysLeft,
      billingUrl: "/pricing",
      overdueDataRequestCount,
    };
  }

  if (!hasShopifyHint) {
    throw redirect("/login");
  }

  const adminCtx = await authenticate.admin(request);
  const shopDomain = adminCtx?.session?.shop || "";
  if (adminCtx?.admin && shopDomain) {
    await syncShopSubscription(adminCtx.admin, shopDomain).catch((err) => {
      console.error("syncShopSubscription_failed", err instanceof Error ? err.message : String(err));
    });
  }
  const shopRecord =
    shopDomain && typeof prisma.shop?.findUnique === "function"
      ? await prisma.shop
          .findUnique({
            where: { shopDomain },
            select: {
              tenantId: true,
              planTier: true,
              monthlyQuestionsUsed: true,
              monthlyQuestionCap: true,
              tenant: {
                select: {
                  planTier: true,
                  subscriptionStatus: true,
                  graceEndsAt: true,
                },
              },
            },
          })
          .catch(() => null)
      : null;

  const rawPlanTier =
    shopRecord?.tenant?.planTier || shopRecord?.planTier || "PAUSED";
  const subscriptionStatus = shopRecord
    ? computeEffectiveStatus(rawPlanTier, shopRecord.tenant?.subscriptionStatus)
    : "ACTIVE";
  const trialDaysLeft = computeTrialDaysLeft(
    subscriptionStatus,
    shopRecord?.tenant?.graceEndsAt,
  );

  const overdueDataRequestCount = await getOverdueDataRequestCount(shopRecord?.tenantId);

  return {
    apiKey: process.env.SHOPIFY_API_KEY || "",
    platform: "SHOPIFY" as const,
    storeName: "",
    planTier: rawPlanTier === "FREE" ? "PAUSED" : rawPlanTier,
    creditsUsed: shopRecord?.monthlyQuestionsUsed ?? 0,
    creditsCap: shopRecord?.monthlyQuestionCap ?? 0,
    unansweredCount: 0,
    subscriptionStatus,
    trialDaysLeft,
    billingUrl: shopDomain ? getManagedPricingUrl(shopDomain) : "/app/settings",
    overdueDataRequestCount,
  };
};

const NAV_GROUPS = [
  {
    label: "Core",
    items: [
      { href: "/app", label: "Overview", icon: LayoutDashboard, matchExact: true },
      { href: "/app/ai", label: "AI Studio", icon: Bot, matchExact: false },
      { href: "/app/inbox", label: "Inbox & Chats", icon: Inbox, matchExact: false },
    ],
  },
  {
    label: "Train & Deploy",
    items: [
      { href: "/app/knowledge", label: "Knowledge Base", icon: BookOpen, matchExact: false },
      { href: "/app/channels", label: "Storefront & Channels", icon: Palette, matchExact: false },
      { href: "/app/insights", label: "Revenue & Insights", icon: BarChart3, matchExact: false },
    ],
  },
  {
    label: "Workspace",
    items: [
      { href: "/app/settings", label: "Settings & Billing", icon: Settings, matchExact: false },
    ],
  },
];

export function OverdueDataRequestBanner({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <div
      role="alert"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "12px",
        flexWrap: "wrap",
        padding: "8px 14px",
        marginBottom: "16px",
        borderRadius: "10px",
        background: "var(--p-color-bg-surface-critical)",
        border: "1px solid var(--p-color-border-critical)",
        color: "var(--p-color-text)",
        fontSize: "12.5px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "8px", flex: 1, minWidth: "220px" }}>
        <AlertTriangle size={15} />
        <span>
          <strong>Overdue Customer Data Request:</strong> {count} pending GDPR/compliance data export{" "}
          {count === 1 ? "request is" : "requests are"} past due.
        </span>
      </div>
      <Link
        to="/app/settings"
        style={{
          fontWeight: 600,
          color: "var(--p-color-text)",
          textDecoration: "underline",
          whiteSpace: "nowrap",
        }}
      >
        Review &amp; Download
      </Link>
    </div>
  );
}

export function SubscriptionStatusBanner({
  status,
  trialDaysLeft,
  billingUrl,
  isShopify,
}: {
  status: string;
  trialDaysLeft: number | null;
  billingUrl: string;
  isShopify: boolean;
}) {
  if (status === "ACTIVE") return null;

  const isPaused = status === "PAUSED" || status === "CANCELED";
  const isTrial = status === "TRIALING";
  if (!isPaused && !isTrial) return null;

  const message = isPaused
    ? "Your storefront widget is paused. Activate Pro ($29/mo) or Growth ($49/mo) to resume."
    : `You're on your 14-day free trial${trialDaysLeft !== null ? ` (${trialDaysLeft} ${trialDaysLeft === 1 ? "day" : "days"} left)` : ""}. Choose Pro ($29/mo) or Growth ($49/mo) to avoid interruption.`;

  const ctaLabel = isPaused ? "Activate Plan" : "Choose Plan";

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "12px",
        flexWrap: "wrap",
        padding: "8px 14px",
        marginBottom: "16px",
        borderRadius: "10px",
        background: isPaused ? "var(--p-color-bg-surface-critical)" : "var(--p-color-bg-surface-info)",
        border: `1px solid ${isPaused ? "var(--p-color-border-critical)" : "var(--p-color-border-info)"}`,
        color: isPaused ? "var(--p-color-text)" : "var(--p-color-text)",
        fontSize: "12.5px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "8px", flex: 1, minWidth: "220px" }}>
        {isPaused ? <AlertTriangle size={15} /> : <Clock size={15} />}
        <span>{message}</span>
      </div>
      {isShopify ? (
        <a
          href={billingUrl}
          target="_top"
          rel="noopener noreferrer"
          style={{
            padding: "5px 11px",
            borderRadius: "6px",
            background: isPaused ? "var(--p-color-text)" : "var(--p-color-bg-fill-brand)",
            color: "var(--p-color-bg-surface)",
            fontSize: "12px",
            fontWeight: 600,
            textDecoration: "none",
            whiteSpace: "nowrap",
          }}
        >
          {ctaLabel}
        </a>
      ) : (
        <Link
          to={billingUrl}
          style={{
            padding: "6px 12px",
            borderRadius: "6px",
            background: isPaused ? "var(--p-color-text)" : "var(--p-color-text-warning)",
            color: "var(--p-color-bg-surface)",
            fontSize: "12.5px",
            fontWeight: 600,
            textDecoration: "none",
            whiteSpace: "nowrap",
          }}
        >
          {ctaLabel}
        </Link>
      )}
    </div>
  );
}

export default function App() {
  const {
    apiKey,
    platform,
    storeName,
    planTier,
    creditsUsed,
    creditsCap,
    unansweredCount,
    subscriptionStatus,
    trialDaysLeft,
    billingUrl,
    overdueDataRequestCount,
  } = useLoaderData<typeof loader>();
  const location = useLocation();
  const [mobileNavOpenPath, setMobileNavOpenPath] = useState<string | null>(null);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const mobileNavOpen = mobileNavOpenPath === location.pathname;
  const setMobileNavOpen = (open: boolean) =>
    setMobileNavOpenPath(open ? location.pathname : null);
  const usagePct = Math.min(100, Math.round((creditsUsed / Math.max(1, creditsCap)) * 100));

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setAiDrawerOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (platform === "STANDALONE") {
    return (
      <div className="gimik-standalone-shell">
        <div
          className={`gimik-mobile-backdrop${mobileNavOpen ? " is-open" : ""}`}
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
        <aside
          className={`gimik-standalone-sidebar${mobileNavOpen ? " is-open" : ""}`}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
              padding: "6px 10px 18px",
              borderBottom: "1px solid var(--p-color-bg-surface-secondary)",
              marginBottom: "12px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span
                style={{
                  width: "30px",
                  height: "30px",
                  borderRadius: "8px",
                  background: "linear-gradient(135deg, var(--p-color-bg-fill-brand) 0%, var(--p-color-bg-fill-brand) 100%)",
                  color: "var(--p-color-bg-surface)",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  boxShadow: "0 2px 6px rgba(79, 70, 229, 0.25)",
                }}
              >
                <Sparkles size={15} />
              </span>
              <div>
                <div style={{ fontSize: "14px", fontWeight: 700, lineHeight: 1.2 }}>
                  Gimik AI
                </div>
                <div style={{ fontSize: "11px", color: "var(--p-color-text-secondary)" }}>
                  Objection Buster
                </div>
              </div>
            </div>
            <button
              type="button"
              className="gimik-mobile-close-btn"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Close navigation menu"
            >
              <X size={16} />
            </button>
          </div>

          <nav
            aria-label="Dashboard Navigation"
            style={{ display: "flex", flexDirection: "column", gap: "2px", flex: 1, overflowY: "auto" }}
          >
            {NAV_GROUPS.map((group) => (
              <div key={group.label} style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                <div className="gimik-nav-group-label">{group.label}</div>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = item.matchExact
                    ? location.pathname === item.href
                    : location.pathname.startsWith(item.href);
                  return (
                    <Link
                      key={item.href}
                      to={item.href}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "10px",
                        padding: "8px 10px",
                        borderRadius: "8px",
                        fontSize: "13.5px",
                        fontWeight: active ? 600 : 500,
                        color: active ? "var(--p-color-bg-fill-brand)" : "var(--p-color-text-secondary)",
                        background: active ? "var(--p-color-bg-surface-info)" : "transparent",
                        borderLeft: active ? "3px solid var(--p-color-bg-fill-brand)" : "3px solid transparent",
                        textDecoration: "none",
                        transition: "background 0.15s ease, color 0.15s ease",
                      }}
                    >
                      <Icon size={16} color={active ? "var(--p-color-bg-fill-brand)" : "var(--p-color-text-secondary)"} />
                      <span style={{ flex: 1 }}>{item.label}</span>
                      {item.href === "/app/inbox" && unansweredCount > 0 && (
                        <span className="gimik-pill-badge is-warn">
                          {unansweredCount}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>

          <div style={{ borderTop: "1px solid var(--p-color-bg-surface-secondary)", paddingTop: "12px", display: "flex", flexDirection: "column", gap: "10px" }}>
            <div className="gimik-credit-card-dark">
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11.5px", color: "var(--p-color-border-strong)", marginBottom: "6px" }}>
                <span>Monthly Credits</span>
                <strong style={{ color: "var(--p-color-bg-surface)", fontVariantNumeric: "tabular-nums" }}>{creditsUsed} / {creditsCap}</strong>
              </div>
              <div style={{ height: "5px", background: "rgba(255,255,255,0.14)", borderRadius: "999px", overflow: "hidden" }}>
                <div style={{ height: "100%", width: `${usagePct}%`, background: usagePct > 85 ? "var(--p-color-text)" : "var(--p-color-bg-fill-brand)", borderRadius: "999px" }} />
              </div>
            </div>
            <Form method="post" action="/logout">
              <button
                type="submit"
                style={{
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  padding: "8px 10px",
                  fontSize: "13px",
                  borderRadius: "8px",
                  border: "1px solid var(--p-color-border)",
                  background: "var(--p-color-bg-surface)",
                  color: "var(--p-color-text-secondary)",
                  cursor: "pointer",
                }}
              >
                <LogOut size={15} />
                <span>Sign out</span>
              </button>
            </Form>
          </div>
        </aside>

        <div className="gimik-standalone-content">
          <header className="gimik-topbar">
            <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", color: "var(--p-color-text)", minWidth: 0 }}>
              <button
                type="button"
                className="gimik-mobile-menu-btn"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open navigation menu"
                aria-expanded={mobileNavOpen}
              >
                <Menu size={18} />
              </button>
              <Store size={15} style={{ flexShrink: 0 }} />
              <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{storeName}</strong>
              <span className="gimik-pill-badge is-neutral">
                {planTier}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setAiDrawerOpen(true)}
              className="gimik-btn-secondary"
            >
              <Sparkles size={14} color="var(--p-color-bg-fill-brand)" />
              <span>Test AI</span>
              <kbd
                style={{
                  fontSize: "10.5px",
                  padding: "1px 5px",
                  borderRadius: "4px",
                  background: "var(--p-color-bg-surface-info)",
                  border: "1px solid var(--p-color-border-info)",
                  color: "var(--p-color-text)",
                  fontFamily: "inherit",
                }}
              >
                ⌘K
              </kbd>
            </button>
          </header>
          <main className="gimik-main-content">
            <OverdueDataRequestBanner count={overdueDataRequestCount} />
            <SubscriptionStatusBanner
              status={subscriptionStatus}
              trialDaysLeft={trialDaysLeft}
              billingUrl={billingUrl}
              isShopify={false}
            />
            <Outlet context={{ shellMode: "STANDALONE" as const }} />
          </main>
        </div>
        <TestAiDrawer open={aiDrawerOpen} onClose={() => setAiDrawerOpen(false)} />
      </div>
    );
  }

  return (
    <AppProvider apiKey={apiKey}>
      <s-app-nav>
        <s-link href="/app">Overview</s-link>
        <s-link href="/app/ai">AI Studio</s-link>
        <s-link href="/app/inbox">Inbox &amp; Chats</s-link>
        <s-link href="/app/knowledge">Knowledge Base</s-link>
        <s-link href="/app/channels">Storefront &amp; Channels</s-link>
        <s-link href="/app/insights">Revenue &amp; Insights</s-link>
        <s-link href="/app/settings">Settings &amp; Billing</s-link>
      </s-app-nav>
      <div style={{ padding: "12px 20px 0" }}>
        <OverdueDataRequestBanner count={overdueDataRequestCount} />
        <SubscriptionStatusBanner
          status={subscriptionStatus}
          trialDaysLeft={trialDaysLeft}
          billingUrl={billingUrl}
          isShopify={true}
        />
      </div>
      <Outlet context={{ shellMode: "SHOPIFY" as const }} />
    </AppProvider>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
