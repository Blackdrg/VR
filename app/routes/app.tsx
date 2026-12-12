import { useState } from "react";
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
  BarChart3,
  BookOpen,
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

import prisma from "../db.server";
import { requireDashboardAuth } from "../services/auth.server";
import { authenticate } from "../shopify.server";
import { SESSION_COOKIE_NAME } from "../utils/auth-context.server";
import "../styles/gimik-admin.css";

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
    return {
      apiKey: "",
      platform: auth.platform,
      storeName: tenant?.name || tenant?.shop?.shopDomain || "Store",
      planTier: tenant?.planTier || tenant?.shop?.planTier || "FREE",
      creditsUsed: tenant?.shop?.monthlyQuestionsUsed ?? 0,
      creditsCap: tenant?.shop?.monthlyQuestionCap ?? 50,
      unansweredCount,
    };
  }

  if (!hasShopifyHint) {
    throw redirect("/login");
  }

  await authenticate.admin(request);
  return {
    apiKey: process.env.SHOPIFY_API_KEY || "",
    platform: "SHOPIFY" as const,
    storeName: "",
    planTier: "FREE",
    creditsUsed: 0,
    creditsCap: 50,
    unansweredCount: 0,
  };
};

const NAV_ITEMS = [
  { href: "/app", label: "Overview", icon: LayoutDashboard, matchExact: true },
  { href: "/app/inbox", label: "Inbox & Q&A", icon: Inbox, matchExact: false },
  { href: "/app/knowledge", label: "Knowledge & AI", icon: BookOpen, matchExact: false },
  { href: "/app/channels", label: "Channels & Widget", icon: Palette, matchExact: false },
  { href: "/app/insights", label: "Insights", icon: BarChart3, matchExact: false },
  { href: "/app/settings", label: "Settings & Billing", icon: Settings, matchExact: false },
];

export default function App() {
  const { apiKey, platform, storeName, planTier, creditsUsed, creditsCap, unansweredCount } =
    useLoaderData<typeof loader>();
  const location = useLocation();
  const [mobileNavOpenPath, setMobileNavOpenPath] = useState<string | null>(null);
  const mobileNavOpen = mobileNavOpenPath === location.pathname;
  const setMobileNavOpen = (open: boolean) =>
    setMobileNavOpenPath(open ? location.pathname : null);
  const usagePct = Math.min(100, Math.round((creditsUsed / Math.max(1, creditsCap)) * 100));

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
              borderBottom: "1px solid #f1f5f9",
              marginBottom: "12px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span
                style={{
                  width: "28px",
                  height: "28px",
                  borderRadius: "8px",
                  background: "#0f172a",
                  color: "#fff",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Sparkles size={15} />
              </span>
              <div>
                <div style={{ fontSize: "14px", fontWeight: 700, lineHeight: 1.2 }}>
                  Gimik AI
                </div>
                <div style={{ fontSize: "11px", color: "#64748b" }}>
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
            style={{ display: "flex", flexDirection: "column", gap: "4px", flex: 1 }}
          >
            {NAV_ITEMS.map((item) => {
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
                    padding: "9px 10px",
                    borderRadius: "8px",
                    fontSize: "13.5px",
                    fontWeight: active ? 600 : 500,
                    color: active ? "#0f172a" : "#475569",
                    background: active ? "#f1f5f9" : "transparent",
                    textDecoration: "none",
                  }}
                >
                  <Icon size={16} />
                  <span style={{ flex: 1 }}>{item.label}</span>
                  {item.href === "/app/inbox" && unansweredCount > 0 && (
                    <span
                      style={{
                        fontSize: "11px",
                        fontWeight: 700,
                        padding: "1px 6px",
                        borderRadius: "999px",
                        background: "#fef3c7",
                        color: "#92400e",
                      }}
                    >
                      {unansweredCount}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          <div style={{ borderTop: "1px solid #f1f5f9", paddingTop: "12px", display: "flex", flexDirection: "column", gap: "10px" }}>
            <div style={{ padding: "8px 10px", borderRadius: "8px", background: "#f8fafc", border: "1px solid #e2e8f0" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11.5px", color: "#475569", marginBottom: "5px" }}>
                <span>Monthly Credits</span>
                <strong>{creditsUsed} / {creditsCap}</strong>
              </div>
              <div style={{ height: "5px", background: "#e2e8f0", borderRadius: "999px", overflow: "hidden" }}>
                <div style={{ height: "100%", width: `${usagePct}%`, background: usagePct > 85 ? "#d97706" : "#059669" }} />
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
                  border: "1px solid #e2e8f0",
                  background: "#ffffff",
                  color: "#475569",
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
            <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", color: "#334155", minWidth: 0 }}>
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
              <span
                style={{
                  fontSize: "11px",
                  fontWeight: 600,
                  padding: "2px 8px",
                  borderRadius: "999px",
                  background: "#f1f5f9",
                  color: "#334155",
                  flexShrink: 0,
                }}
              >
                {planTier}
              </span>
            </div>
            <div
              style={{
                fontSize: "12px",
                fontWeight: 600,
                padding: "4px 10px",
                borderRadius: "999px",
                background: "#f8fafc",
                border: "1px solid #e2e8f0",
                color: "#334155",
                whiteSpace: "nowrap",
              }}
            >
              AI Credits: {creditsUsed.toLocaleString()} / {creditsCap.toLocaleString()}
            </div>
          </header>
          <main className="gimik-main-content">
            <Outlet />
          </main>
        </div>
      </div>
    );
  }

  return (
    <AppProvider apiKey={apiKey}>
      <s-app-nav>
        <s-link href="/app">Overview</s-link>
        <s-link href="/app/inbox">Inbox &amp; Q&amp;A</s-link>
        <s-link href="/app/knowledge">Knowledge &amp; AI</s-link>
        <s-link href="/app/channels">Channels &amp; Widget</s-link>
        <s-link href="/app/insights">Insights</s-link>
        <s-link href="/app/settings">Settings &amp; Billing</s-link>
      </s-app-nav>
      <Outlet />
    </AppProvider>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
