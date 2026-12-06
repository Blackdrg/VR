import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { Form, Outlet, useLoaderData, useRouteError } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";

import { requireDashboardAuth } from "../services/auth.server";
import { authenticate } from "../shopify.server";
import { SESSION_COOKIE_NAME } from "../utils/auth-context.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  const cookie = request.headers.get("Cookie") || "";
  const hasStandaloneCookie = cookie.includes(`${SESSION_COOKIE_NAME}=`);
  const hasShopifyHint =
    url.searchParams.has("shop") ||
    url.searchParams.has("id_token") ||
    Boolean(request.headers.get("Authorization")?.startsWith("Bearer "));

  if (hasStandaloneCookie && !hasShopifyHint) {
    const auth = await requireDashboardAuth(request);
    return {
      apiKey: "",
      platform: auth.platform,
    };
  }

  await authenticate.admin(request);
  return {
    apiKey: process.env.SHOPIFY_API_KEY || "",
    platform: "SHOPIFY" as const,
  };
};

export default function App() {
  const { apiKey, platform } = useLoaderData<typeof loader>();

  if (platform === "STANDALONE") {
    return (
      <div
        style={{
          fontFamily: "system-ui, -apple-system, sans-serif",
          minHeight: "100vh",
          background: "#f9fafb",
          color: "#111827",
        }}
      >
        <header
          style={{
            background: "#fff",
            borderBottom: "1px solid #e5e7eb",
            padding: "12px 24px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "12px",
          }}
        >
          <strong style={{ fontSize: "15px" }}>Gimik AI Product FAQ</strong>
          <nav
            aria-label="Dashboard Navigation"
            style={{ display: "flex", alignItems: "center", gap: "16px", flexWrap: "wrap", fontSize: "14px" }}
          >
            <a href="/app">Dashboard</a>
            <a href="/app/questions">Q&amp;A Manager</a>
            <a href="/app/customize">Customize Widget</a>
            <a href="/app/sandbox">AI Sandbox</a>
            <a href="/app/insights">Insights &amp; Audit</a>
            <a href="/app/billing">Billing &amp; Plans</a>
            <Form method="post" action="/logout" style={{ display: "inline" }}>
              <button
                type="submit"
                style={{
                  padding: "5px 10px",
                  fontSize: "13px",
                  borderRadius: "6px",
                  border: "1px solid #d1d5db",
                  background: "#ffffff",
                  color: "#111827",
                  cursor: "pointer",
                }}
              >
                Sign out
              </button>
            </Form>
          </nav>
        </header>
        <main style={{ maxWidth: 1120, margin: "0 auto", padding: "24px 20px" }}>
          <Outlet />
        </main>
      </div>
    );
  }

  return (
    <AppProvider apiKey={apiKey}>
      <s-app-nav>
        <s-link href="/app">Dashboard</s-link>
        <s-link href="/app/questions">Q&amp;A Manager</s-link>
        <s-link href="/app/customize">Customize Widget</s-link>
        <s-link href="/app/sandbox">AI Sandbox</s-link>
        <s-link href="/app/insights">Insights &amp; Audit</s-link>
        <s-link href="/app/billing">Billing &amp; Plans</s-link>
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
