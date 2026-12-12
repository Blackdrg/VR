import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authenticateWebhook: vi.fn(),
  resolveAdminContext: vi.fn(),
  buildObjectionReport: vi.fn(),
  syncPoliciesIfStale: vi.fn(),
  syncShopSubscription: vi.fn(),
  shopFindUnique: vi.fn(),
  shopDeleteMany: vi.fn(),
  sessionDeleteMany: vi.fn(),
  tenantFindUnique: vi.fn(),
  tenantDeleteMany: vi.fn(),
  auditLogDeleteMany: vi.fn(),
  auditLogFindMany: vi.fn(),
  auditLogFindFirst: vi.fn(),
  conversationDeleteMany: vi.fn(),
  conversationFindMany: vi.fn(),
  productContextCount: vi.fn(),
  productContextFindMany: vi.fn(),
  questionLogCount: vi.fn(),
  questionLogFindMany: vi.fn(),
  faqCacheCount: vi.fn(),
  faqCacheFindMany: vi.fn(),
  orderAttributionAggregate: vi.fn(),
  orderAttributionFindFirst: vi.fn(),
  atcEventCount: vi.fn(),
  storeConnectionCount: vi.fn(),
  knowledgeChunkFindMany: vi.fn(),
  helpdeskIntegrationFindUnique: vi.fn(),
  whatsAppContactFindMany: vi.fn(),
  tenantMemberFindMany: vi.fn(),
}));

vi.mock("../../shopify.server", () => ({
  authenticate: {
    webhook: mocks.authenticateWebhook,
    admin: vi.fn(),
  },
}));

vi.mock("../../utils/admin-session.server", () => ({
  resolveAdminContext: mocks.resolveAdminContext,
}));

vi.mock("../../services/objection-intelligence.server", () => ({
  buildObjectionReport: mocks.buildObjectionReport,
}));

vi.mock("../../services/sync.server", () => ({
  syncPoliciesIfStale: mocks.syncPoliciesIfStale,
  startBackgroundSync: vi.fn(),
}));

vi.mock("../../services/billing.server", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../../services/billing.server")>();
  return {
    ...orig,
    syncShopSubscription: mocks.syncShopSubscription,
  };
});

vi.mock("../../db.server", () => ({
  default: {
    shop: {
      findUnique: mocks.shopFindUnique,
      deleteMany: mocks.shopDeleteMany,
    },
    session: { deleteMany: mocks.sessionDeleteMany },
    tenant: {
      findUnique: mocks.tenantFindUnique,
      deleteMany: mocks.tenantDeleteMany,
    },
    auditLog: {
      deleteMany: mocks.auditLogDeleteMany,
      findMany: mocks.auditLogFindMany,
      findFirst: mocks.auditLogFindFirst,
    },
    conversation: {
      deleteMany: mocks.conversationDeleteMany,
      findMany: mocks.conversationFindMany,
    },
    productContext: {
      count: mocks.productContextCount,
      findMany: mocks.productContextFindMany,
    },
    questionLog: {
      count: mocks.questionLogCount,
      findMany: mocks.questionLogFindMany,
    },
    faqCache: {
      count: mocks.faqCacheCount,
      findMany: mocks.faqCacheFindMany,
    },
    orderAttribution: {
      aggregate: mocks.orderAttributionAggregate,
      findFirst: mocks.orderAttributionFindFirst,
    },
    atcEvent: { count: mocks.atcEventCount },
    storeConnection: { count: mocks.storeConnectionCount },
    knowledgeChunk: { findMany: mocks.knowledgeChunkFindMany },
    helpdeskConnection: { findUnique: mocks.helpdeskIntegrationFindUnique },
    whatsAppContact: { findMany: mocks.whatsAppContactFindMany },
    tenantMember: { findMany: mocks.tenantMemberFindMany },
  },
}));

import { action as complianceAction } from "../webhooks.compliance";
import { loader as indexLoader } from "../app._index";
import { loader as inboxLoader } from "../app.inbox";
import { loader as knowledgeLoader } from "../app.knowledge";
import { loader as channelsLoader } from "../app.channels";
import { loader as insightsLoader } from "../app.insights";
import { loader as settingsLoader } from "../app.settings";

function makeLoaderArgs(url: string) {
  const request = new Request(url);
  return {
    request,
    params: {},
    context: {},
    url: new URL(url),
    pattern: new URL(url).pathname,
  };
}

describe("Shopify App Store compliance", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.resolveAdminContext.mockResolvedValue({
      platform: "SHOPIFY",
      role: "OWNER",
      userId: null,
      tenantId: "tenant_1",
      shopDomain: "demo-store.myshopify.com",
      admin: { graphql: vi.fn() },
      shop: {
        id: "shop_1",
        shopDomain: "demo-store.myshopify.com",
        tenantId: "tenant_1",
        planTier: "FREE",
        monthlyQuestionsUsed: 0,
        monthlyQuestionCap: 50,
        syncStatus: "IDLE",
        lastSyncedAt: null,
        supportEmail: null,
        widgetConfig: null,
        policyContext: null,
      },
    });

    mocks.syncPoliciesIfStale.mockResolvedValue(undefined);
    mocks.syncShopSubscription.mockResolvedValue(undefined);
    mocks.buildObjectionReport.mockResolvedValue({
      analyzedQuestions: 0,
      clusters: [],
    });

    mocks.productContextCount.mockResolvedValue(0);
    mocks.productContextFindMany.mockResolvedValue([]);
    mocks.questionLogCount.mockResolvedValue(0);
    mocks.questionLogFindMany.mockResolvedValue([]);
    mocks.faqCacheCount.mockResolvedValue(0);
    mocks.faqCacheFindMany.mockResolvedValue([]);
    mocks.orderAttributionAggregate.mockResolvedValue({
      _sum: { totalPrice: null },
      _count: { _all: 0 },
    });
    mocks.orderAttributionFindFirst.mockResolvedValue(null);
    mocks.atcEventCount.mockResolvedValue(0);
    mocks.storeConnectionCount.mockResolvedValue(0);
    mocks.conversationFindMany.mockResolvedValue([]);
    mocks.knowledgeChunkFindMany.mockResolvedValue([]);
    mocks.tenantFindUnique.mockResolvedValue(null);
    mocks.helpdeskIntegrationFindUnique.mockResolvedValue(null);
    mocks.whatsAppContactFindMany.mockResolvedValue([]);
    mocks.tenantMemberFindMany.mockResolvedValue([]);
    mocks.auditLogFindMany.mockResolvedValue([]);
    mocks.auditLogFindFirst.mockResolvedValue(null);
  });

  it("returns 401 when compliance webhook HMAC verification fails", async () => {
    mocks.authenticateWebhook.mockRejectedValue(new Response(null, { status: 401 }));

    const req = new Request("https://app.example.com/webhooks/compliance", {
      method: "POST",
      headers: { "X-Shopify-Hmac-Sha256": "tampered" },
      body: JSON.stringify({ shop_domain: "demo-store.myshopify.com" }),
    });

    const res = await complianceAction({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/webhooks/compliance",
    });

    expect(res.status).toBe(401);
  });

  it("purges Shop, Session, Tenant, and AuditLog rows on SHOP_REDACT", async () => {
    mocks.authenticateWebhook.mockResolvedValue({
      shop: "demo-store.myshopify.com",
      topic: "SHOP_REDACT",
      payload: { shop_id: 123, shop_domain: "demo-store.myshopify.com" },
    });
    mocks.shopFindUnique.mockResolvedValue({ id: "shop_1", tenantId: "tenant_1" });
    mocks.auditLogDeleteMany.mockResolvedValue({ count: 2 });
    mocks.shopDeleteMany.mockResolvedValue({ count: 1 });
    mocks.sessionDeleteMany.mockResolvedValue({ count: 1 });
    mocks.tenantDeleteMany.mockResolvedValue({ count: 1 });

    const req = new Request("https://app.example.com/webhooks/compliance", {
      method: "POST",
      body: JSON.stringify({ shop_domain: "demo-store.myshopify.com" }),
    });

    const res = await complianceAction({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/webhooks/compliance",
    });

    expect(res.status).toBe(200);
    expect(mocks.auditLogDeleteMany).toHaveBeenCalledWith({
      where: {
        OR: [{ shopId: "shop_1" }, { tenantId: "tenant_1" }],
      },
    });
    expect(mocks.shopDeleteMany).toHaveBeenCalledWith({
      where: { shopDomain: "demo-store.myshopify.com" },
    });
    expect(mocks.sessionDeleteMany).toHaveBeenCalledWith({
      where: { shop: "demo-store.myshopify.com" },
    });
    expect(mocks.tenantDeleteMany).toHaveBeenCalledWith({
      where: { id: "tenant_1" },
    });
  });

  it("runs all 6 admin loaders cleanly on a zero-data dev store", async () => {
    const [idx, inbox, knowledge, channels, insights, settings] =
      await Promise.all([
        indexLoader(makeLoaderArgs("https://app.example.com/app?shop=demo-store.myshopify.com")),
        inboxLoader(makeLoaderArgs("https://app.example.com/app/inbox?shop=demo-store.myshopify.com")),
        knowledgeLoader(makeLoaderArgs("https://app.example.com/app/knowledge?shop=demo-store.myshopify.com")),
        channelsLoader(makeLoaderArgs("https://app.example.com/app/channels?shop=demo-store.myshopify.com")),
        insightsLoader(makeLoaderArgs("https://app.example.com/app/insights?shop=demo-store.myshopify.com")),
        settingsLoader(makeLoaderArgs("https://app.example.com/app/settings?shop=demo-store.myshopify.com")),
      ]);

    expect(idx.total30d).toBe(0);
    expect(idx.onboarding.catalogSynced).toBe(false);
    expect(idx.onboarding.testedFirstQuestion).toBe(false);
    expect(inbox.unansweredLogs).toEqual([]);
    expect(knowledge.productCount).toBe(0);
    expect(channels.widget.isEnabled).toBe(true);
    expect(insights.funnel.questions).toBe(0);
    expect(settings.platform).toBe("SHOPIFY");
    expect(settings.managedPricingUrl).toMatch(
      /^https:\/\/admin\.shopify\.com\/store\/demo-store\/charges\/.+\/pricing_plans$/,
    );
    expect(JSON.stringify(idx)).not.toMatch(/\/pricing(?:"|$|\?)|stripe|razorpay/i);
    expect(JSON.stringify(settings)).not.toMatch(/\/pricing(?:"|$|\?)|stripe|razorpay/i);
  });
});
