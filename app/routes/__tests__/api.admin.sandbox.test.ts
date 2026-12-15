import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveAdminContext: vi.fn(),
  productContextFindMany: vi.fn(),
  productContextFindFirst: vi.fn(),
  generateGroundedAnswer: vi.fn(),
  lookupCachedAnswer: vi.fn(),
  checkRateLimitAsync: vi.fn(),
  checkDailyTenantLlmCircuitBreaker: vi.fn(),
}));

vi.mock("../../utils/admin-session.server", () => ({
  resolveAdminContext: mocks.resolveAdminContext,
  assertRole: (ctx: { role: string }, allowed: readonly string[]) => {
    if (!allowed.includes(ctx.role)) {
      throw new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 });
    }
  },
}));

vi.mock("../../db.server", () => ({
  default: {
    productContext: {
      findMany: mocks.productContextFindMany,
      findFirst: mocks.productContextFindFirst,
    },
    tenant: { update: vi.fn().mockResolvedValue({}) },
  },
}));

vi.mock("../../services/ai.server", () => ({
  generateGroundedAnswer: mocks.generateGroundedAnswer,
}));

vi.mock("../../services/cache.server", () => ({
  lookupCachedAnswer: mocks.lookupCachedAnswer,
  hashQuestion: vi.fn(() => "hash_1"),
  normalizeQuestion: vi.fn((q: string) => q.toLowerCase()),
  saveCachedAnswer: vi.fn(),
  invalidateShopCache: vi.fn(),
}));

vi.mock("../../services/ratelimit.server", () => ({
  checkRateLimitAsync: mocks.checkRateLimitAsync,
  checkDailyTenantLlmCircuitBreaker: mocks.checkDailyTenantLlmCircuitBreaker,
}));

vi.mock("../../utils/audit.server", () => ({
  recordAuditLog: vi.fn(),
}));

import { action, loader } from "../api.admin.sandbox";

describe("api.admin.sandbox auth & tenant scoping", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.checkRateLimitAsync.mockResolvedValue({ allowed: true });
    mocks.checkDailyTenantLlmCircuitBreaker.mockResolvedValue({ allowed: true });
    mocks.lookupCachedAnswer.mockResolvedValue({ hit: false });
  });

  it("rejects unauthenticated GET and POST requests without querying products or calling Gemini", async () => {
    mocks.resolveAdminContext.mockRejectedValue(
      new Response(null, { status: 302, headers: { Location: "/login" } }),
    );

    await expect(
      loader({
        request: new Request("https://app.test/api/admin/sandbox"),
        params: {},
        context: {},
        url: new URL("https://app.test/api/admin/sandbox"),
        pattern: "/api/admin/sandbox",
      }),
    ).rejects.toBeInstanceOf(Response);

    const fd = new FormData();
    fd.set("intent", "testSandbox");
    fd.set("question", "Is it waterproof?");

    await expect(
      action({
        request: new Request("https://app.test/api/admin/sandbox", {
          method: "POST",
          body: fd,
        }),
        params: {},
        context: {},
        url: new URL("https://app.test/api/admin/sandbox"),
        pattern: "/api/admin/sandbox",
      }),
    ).rejects.toBeInstanceOf(Response);

    expect(mocks.productContextFindMany).not.toHaveBeenCalled();
    expect(mocks.productContextFindFirst).not.toHaveBeenCalled();
    expect(mocks.generateGroundedAnswer).not.toHaveBeenCalled();
  });

  it("scopes GET product list and POST sandbox lookup strictly to the authenticated tenant's shopId", async () => {
    mocks.resolveAdminContext.mockResolvedValue({
      platform: "STANDALONE",
      role: "OWNER",
      userId: "user_a",
      tenantId: "tenant_a",
      shopDomain: "tenant-a.example.com",
      admin: null,
      shop: {
        id: "shop_tenant_a",
        shopDomain: "tenant-a.example.com",
        supportEmail: "support@tenant-a.example.com",
        widgetConfig: { customInstructions: null },
        policyContext: null,
      },
    });
    mocks.productContextFindMany.mockResolvedValue([
      { id: "p_a1", shopifyProductId: "prod_a1", title: "Tenant A Jacket" },
    ]);
    mocks.productContextFindFirst.mockResolvedValue({
      id: "p_a1",
      shopifyProductId: "prod_a1",
      title: "Tenant A Jacket",
      descriptionText: "Waterproof shell",
      variantsSummary: "M, L",
    });
    mocks.generateGroundedAnswer.mockResolvedValue({
      answer: "Yes, Tenant A Jacket is waterproof.",
      wasFallback: false,
      model: "gemini-2.5-flash-lite",
    });

    const getRes = await loader({
      request: new Request("https://app.test/api/admin/sandbox"),
      params: {},
      context: {},
      url: new URL("https://app.test/api/admin/sandbox"),
      pattern: "/api/admin/sandbox",
    });
    expect(getRes.status).toBe(200);
    expect(mocks.productContextFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { shopId: "shop_tenant_a" },
      }),
    );

    const fd = new FormData();
    fd.set("intent", "testSandbox");
    fd.set("productId", "p_other_tenant");
    fd.set("question", "Is it waterproof?");

    const postRes = await action({
      request: new Request("https://app.test/api/admin/sandbox", {
        method: "POST",
        body: fd,
      }),
      params: {},
      context: {},
      url: new URL("https://app.test/api/admin/sandbox"),
      pattern: "/api/admin/sandbox",
    });
    expect(postRes.status).toBe(200);
    expect(mocks.productContextFindFirst).toHaveBeenCalledWith({
      where: { shopId: "shop_tenant_a", id: "p_other_tenant" },
    });
  });
});
