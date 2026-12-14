import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireDashboardAuth: vi.fn(),
  authenticateAdmin: vi.fn(),
  tenantFindUnique: vi.fn(),
  shopFindUnique: vi.fn(),
  questionLogCount: vi.fn(),
  loaderData: null as unknown,
}));

vi.mock("react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router")>();
  return {
    ...actual,
    useLoaderData: () => mocks.loaderData,
    useLocation: () => ({ pathname: "/app", search: "" }),
    useRouteError: () => null,
    Link: ({ to, children, ...rest }: { to: string; children: React.ReactNode }) => (
      <a href={to} {...rest}>
        {children}
      </a>
    ),
    Form: ({ children, ...rest }: { children: React.ReactNode }) => (
      <form {...rest}>{children}</form>
    ),
    Outlet: () => <div data-testid="outlet" />,
  };
});

vi.mock("@shopify/shopify-app-react-router/react", () => ({
  AppProvider: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("../../shopify.server", () => ({
  authenticate: { admin: mocks.authenticateAdmin },
}));

vi.mock("../../services/auth.server", () => ({
  requireDashboardAuth: mocks.requireDashboardAuth,
}));

vi.mock("../../db.server", () => ({
  default: {
    tenant: { findUnique: mocks.tenantFindUnique },
    shop: { findUnique: mocks.shopFindUnique },
    questionLog: { count: mocks.questionLogCount },
  },
}));

import { GrowthUpsellPreview } from "../../components/GrowthUpsellPreview";
import { getRequestId } from "../../utils/logger.server";
import { SubscriptionStatusBanner, loader } from "../app";

describe("app.tsx subscription status banner & Shopify isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.questionLogCount.mockResolvedValue(0);
  });

  it("renders PAUSED banner for standalone PAUSED/FREE tenants and no banner for ACTIVE", async () => {
    mocks.requireDashboardAuth.mockResolvedValue({
      platform: "STANDALONE",
      tenantId: "t_1",
    });
    mocks.tenantFindUnique.mockResolvedValue({
      name: "Demo Woo",
      planTier: "FREE",
      subscriptionStatus: "PAUSED",
      graceEndsAt: null,
      shop: { id: "s_1", shopDomain: "woo.example.com", planTier: "FREE", monthlyQuestionsUsed: 0, monthlyQuestionCap: 0 },
    });

    const pausedData = await loader({
      request: new Request("https://app.test/app", {
        headers: { Cookie: "gimik_session=tok1" },
      }),
      params: {},
      context: {},
      url: new URL("https://app.test/app"),
      pattern: "/app",
    });
    expect(pausedData.subscriptionStatus).toBe("PAUSED");
    expect(pausedData.billingUrl).toBe("/pricing");

    const pausedHtml = renderToStaticMarkup(
      <SubscriptionStatusBanner
        status={pausedData.subscriptionStatus}
        trialDaysLeft={pausedData.trialDaysLeft}
        billingUrl={pausedData.billingUrl}
        isShopify={false}
      />,
    );
    expect(pausedHtml).toContain("Your storefront widget is paused");
    expect(pausedHtml).toContain('href="/pricing"');

    // ACTIVE hides banner
    const activeHtml = renderToStaticMarkup(
      <SubscriptionStatusBanner
        status="ACTIVE"
        trialDaysLeft={null}
        billingUrl="/pricing"
        isShopify={false}
      />,
    );
    expect(activeHtml).toBe("");
  });

  it("renders TRIALING banner with Shopify Managed Pricing URL for Shopify tenants", async () => {
    mocks.authenticateAdmin.mockResolvedValue({
      session: { shop: "my-store.myshopify.com" },
    });
    mocks.shopFindUnique.mockResolvedValue({
      planTier: "PRO",
      monthlyQuestionsUsed: 12,
      monthlyQuestionCap: 3000,
      tenant: {
        planTier: "PRO",
        subscriptionStatus: "TRIALING",
        graceEndsAt: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
      },
    });

    const data = await loader({
      request: new Request("https://app.test/app?shop=my-store.myshopify.com&embedded=1"),
      params: {},
      context: {},
      url: new URL("https://app.test/app?shop=my-store.myshopify.com&embedded=1"),
      pattern: "/app",
    });

    expect(data.platform).toBe("SHOPIFY");
    expect(data.subscriptionStatus).toBe("TRIALING");
    expect(data.trialDaysLeft).toBeGreaterThanOrEqual(9);
    expect(data.billingUrl).toContain(
      "https://admin.shopify.com/store/my-store/charges/",
    );

    const html = renderToStaticMarkup(
      <SubscriptionStatusBanner
        status={data.subscriptionStatus}
        trialDaysLeft={data.trialDaysLeft}
        billingUrl={data.billingUrl}
        isShopify={true}
      />,
    );
    expect(html).toContain("14-day free trial");
    expect(html).toContain("https://admin.shopify.com/store/my-store/charges/");
    expect(html).not.toContain("stripe");
    expect(html).not.toContain("razorpay");
  });

  it("GrowthUpsellPreview enforces Shopify Managed Pricing isolation and getRequestId extracts correlation headers", () => {
    const shopifyHtml = renderToStaticMarkup(
      <GrowthUpsellPreview
        featureName="WhatsApp Cloud API"
        roiSummary="Recover carts on WhatsApp."
        platform="SHOPIFY"
        upgradeUrl="https://admin.shopify.com/store/demo/charges/gimik/pricing_plans"
      />,
    );
    expect(shopifyHtml).toContain("Unlock WhatsApp Cloud API");
    expect(shopifyHtml).toContain('target="_top"');
    expect(shopifyHtml).toContain("https://admin.shopify.com/store/demo/charges/gimik/pricing_plans");

    const standaloneHtml = renderToStaticMarkup(
      <GrowthUpsellPreview
        featureName="Objection Intelligence"
        roiSummary="Cluster shopper objections."
        platform="STANDALONE"
        upgradeUrl="/pricing"
      />,
    );
    expect(standaloneHtml).toContain('href="/pricing"');

    const req = new Request("https://app.test/internal/tasks/process-webhook", {
      headers: { "x-request-id": "req_trace_999" },
    });
    expect(getRequestId(req)).toBe("req_trace_999");
  });
});
