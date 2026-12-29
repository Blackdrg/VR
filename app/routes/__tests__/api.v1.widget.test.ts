import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authenticateSdkTenant: vi.fn(),
  checkRateLimitAsync: vi.fn(),
  getClientIp: vi.fn(),
  lookupCachedAnswer: vi.fn(),
  saveCachedAnswer: vi.fn(),
  generateGroundedAnswer: vi.fn(),
  checkTenantQuota: vi.fn(),
  incrementTenantUsage: vi.fn(),
  recordTenantUsageDaily: vi.fn(),
  resolveExecutionMode: vi.fn(),
  retrieveKnowledgeContext: vi.fn(),
  prisma: {
    faqCache: { findMany: vi.fn() },
    productContext: { findUnique: vi.fn() },
    questionLog: { create: vi.fn(), updateMany: vi.fn() },
  },
}));

vi.mock("../../utils/sdk-auth.server", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../utils/sdk-auth.server")>();
  return {
    ...actual,
    authenticateSdkTenant: mocks.authenticateSdkTenant,
  };
});
vi.mock("../../services/ratelimit.server", () => ({
  checkRateLimitAsync: mocks.checkRateLimitAsync,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }),
  checkDailyTenantLlmCircuitBreaker: vi
    .fn()
    .mockResolvedValue({ allowed: true, count: 1, limit: 1000 }),
}));
vi.mock("../../utils/proxy-hmac.server", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../utils/proxy-hmac.server")>();
  return {
    ...actual,
    getClientIp: mocks.getClientIp,
  };
});
vi.mock("../../services/cache.server", () => ({
  lookupCachedAnswer: mocks.lookupCachedAnswer,
  saveCachedAnswer: mocks.saveCachedAnswer,
}));
vi.mock("../../services/ai.server", () => ({
  generateGroundedAnswer: mocks.generateGroundedAnswer,
  deriveAnswerSource: () => "Product Details",
}));
vi.mock("../../services/billing.server", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../services/billing.server")>();
  return {
    ...actual,
    checkTenantQuota: mocks.checkTenantQuota,
    incrementTenantUsage: mocks.incrementTenantUsage,
    recordTenantUsageDaily: mocks.recordTenantUsageDaily,
  };
});
vi.mock("../../services/quota.server", () => ({
  resolveExecutionMode: mocks.resolveExecutionMode,
}));
vi.mock("../../services/knowledge-ingest.server", () => ({
  retrieveKnowledgeContext: mocks.retrieveKnowledgeContext,
}));
vi.mock("../../db.server", () => ({ default: mocks.prisma }));

import { loader as configLoader } from "../api.v1.widget.config";
import { action as askAction, loader as askLoader } from "../api.v1.widget.ask";

describe("api.v1.widget.config", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("handles OPTIONS preflight with 204 and CORS headers", async () => {
    const req = new Request("https://app.example.com/api/v1/widget/config", {
      method: "OPTIONS",
      headers: { origin: "https://store.example.com" },
    });
    const res = await configLoader({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/api/v1/widget/config",
    });
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://store.example.com",
    );
  });

  it("returns 401 when SDK auth fails", async () => {
    mocks.authenticateSdkTenant.mockResolvedValue({
      ok: false,
      status: 401,
      error: "Invalid publishable key",
    });
    const req = new Request("https://app.example.com/api/v1/widget/config");
    const res = await configLoader({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/api/v1/widget/config",
    });
    expect(res.status).toBe(401);
  });

  it("returns widget config and topFaqs for authenticated tenant", async () => {
    mocks.authenticateSdkTenant.mockResolvedValue({
      ok: true,
      origin: "https://store.example.com",
      tenant: {
        id: "t1",
        shop: {
          id: "s1",
          widgetConfig: {
            isEnabled: true,
            headingText: "Ask AI",
            placeholderText: "Type here...",
            accentColor: "#2563eb",
            borderRadiusPx: 12,
            quickChips: JSON.stringify(["Fit?", "Shipping?"]),
          },
        },
      },
    });
    mocks.prisma.faqCache.findMany.mockResolvedValue([
      { originalQuestion: "Fit?", answerText: "True to size." },
    ]);

    const req = new Request(
      "https://app.example.com/api/v1/widget/config?productId=999",
      { headers: { origin: "https://store.example.com" } },
    );
    const res = await configLoader({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/api/v1/widget/config",
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.headingText).toBe("Ask AI");
    expect(body.quickChips).toEqual(["Fit?", "Shipping?"]);
    expect(body.topFaqs).toHaveLength(1);
  });

  it("bypasses Upstash Redis for oversized or malformed productId inputs", async () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://redis.example.com";
    process.env.UPSTASH_REDIS_REST_TOKEN = "tok_test";
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    mocks.authenticateSdkTenant.mockResolvedValue({
      ok: true,
      origin: "https://store.example.com",
      tenant: {
        id: "t1",
        shop: { id: "s1", widgetConfig: null },
      },
    });
    mocks.prisma.faqCache.findMany.mockResolvedValue([]);
    mocks.prisma.productContext.findUnique.mockResolvedValue(null);

    try {
      const oversized = "a".repeat(65);
      const reqOversized = new Request(
        `https://app.example.com/api/v1/widget/config?productId=${oversized}`,
        { headers: { origin: "https://store.example.com" } },
      );
      const resOversized = await configLoader({
        request: reqOversized,
        params: {},
        context: {},
        url: new URL(reqOversized.url),
        pattern: "/api/v1/widget/config",
      });
      expect(resOversized.status).toBe(200);

      const reqMalformed = new Request(
        "https://app.example.com/api/v1/widget/config?productId=bad%3Cscript%3E",
        { headers: { origin: "https://store.example.com" } },
      );
      const resMalformed = await configLoader({
        request: reqMalformed,
        params: {},
        context: {},
        url: new URL(reqMalformed.url),
        pattern: "/api/v1/widget/config",
      });
      expect(resMalformed.status).toBe(200);

      const reqSpaces = new Request(
        "https://app.example.com/api/v1/widget/config?productId=bad%20id%0A",
        { headers: { origin: "https://store.example.com" } },
      );
      const resSpaces = await configLoader({
        request: reqSpaces,
        params: {},
        context: {},
        url: new URL(reqSpaces.url),
        pattern: "/api/v1/widget/config",
      });
      expect(resSpaces.status).toBe(200);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
      delete process.env.UPSTASH_REDIS_REST_URL;
      delete process.env.UPSTASH_REDIS_REST_TOKEN;
    }
  });

  it("returns isEnabled: false for legacy FREE or PAUSED tenants", async () => {
    mocks.authenticateSdkTenant.mockResolvedValue({
      ok: true,
      origin: "https://store.example.com",
      tenant: {
        id: "t_paused",
        planTier: "FREE",
        subscriptionStatus: "PAUSED",
        shop: { id: "s1", widgetConfig: { isEnabled: true } },
      },
    });
    const req = new Request("https://app.example.com/api/v1/widget/config", {
      headers: { origin: "https://store.example.com" },
    });
    const res = await configLoader({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/api/v1/widget/config",
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.isEnabled).toBe(false);
    expect(body.canUseAgentChat).toBe(false);
  });

  it("exposes canUseAgentChat: false for PRO and true for GROWTH", async () => {
    mocks.authenticateSdkTenant.mockResolvedValueOnce({
      ok: true,
      origin: "https://store.example.com",
      tenant: {
        id: "t_pro",
        planTier: "PRO",
        subscriptionStatus: "ACTIVE",
        shop: { id: "s1", widgetConfig: { isEnabled: true } },
      },
    });
    const proRes = await configLoader({
      request: new Request("https://app.example.com/api/v1/widget/config"),
      params: {},
      context: {},
      url: new URL("https://app.example.com/api/v1/widget/config"),
      pattern: "/api/v1/widget/config",
    });
    expect((await proRes.json()).canUseAgentChat).toBe(false);

    mocks.authenticateSdkTenant.mockResolvedValueOnce({
      ok: true,
      origin: "https://store.example.com",
      tenant: {
        id: "t_growth",
        planTier: "GROWTH",
        subscriptionStatus: "ACTIVE",
        shop: { id: "s1", widgetConfig: { isEnabled: true } },
      },
    });
    const growthRes = await configLoader({
      request: new Request("https://app.example.com/api/v1/widget/config"),
      params: {},
      context: {},
      url: new URL("https://app.example.com/api/v1/widget/config"),
      pattern: "/api/v1/widget/config",
    });
    expect((await growthRes.json()).canUseAgentChat).toBe(true);
  });
});

describe("api.v1.widget.ask", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getClientIp.mockReturnValue("10.0.0.1");
    mocks.checkRateLimitAsync.mockResolvedValue({
      allowed: true,
      remaining: 9,
      resetMs: 60_000,
    });
    mocks.checkTenantQuota.mockResolvedValue({
      allowed: true,
      limitReached: false,
      tenant: null,
    });
    mocks.resolveExecutionMode.mockResolvedValue({
      mode: "FULL_AI",
      remaining: 2999,
    });
  });

  it("handles OPTIONS preflight in loader with 204 and CORS headers", async () => {
    const req = new Request("https://app.example.com/api/v1/widget/ask", {
      method: "OPTIONS",
      headers: { origin: "https://store.example.com" },
    });
    const res = await askLoader({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/api/v1/widget/ask",
    });
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://store.example.com",
    );
  });

  it("returns 429 when rate limited", async () => {
    mocks.authenticateSdkTenant.mockResolvedValue({
      ok: true,
      tenant: { id: "t1", shop: { id: "s1" } },
    });
    mocks.checkRateLimitAsync.mockResolvedValue({
      allowed: false,
      remaining: 0,
      resetMs: 30_000,
    });
    const req = new Request("https://app.example.com/api/v1/widget/ask", {
      method: "POST",
      body: JSON.stringify({ productId: "1", question: "Hi?" }),
    });
    const res = await askAction({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/api/v1/widget/ask",
    });
    expect(res.status).toBe(429);
  });

  it("returns cached answer when cache hits", async () => {
    mocks.authenticateSdkTenant.mockResolvedValue({
      ok: true,
      tenant: {
        id: "t1",
        planTier: "FREE",
        shop: { id: "s1", policyContext: null, widgetConfig: null },
      },
    });
    mocks.lookupCachedAnswer.mockResolvedValue({
      hit: true,
      answerText: "Ships in 2 days.",
      questionHash: "h1",
    });
    mocks.prisma.productContext.findUnique.mockResolvedValue({ title: "Jacket" });
    mocks.prisma.questionLog.create.mockResolvedValue({ id: "log_1" });

    const req = new Request("https://app.example.com/api/v1/widget/ask", {
      method: "POST",
      body: JSON.stringify({ productId: "123", question: "Shipping?" }),
    });
    const res = await askAction({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/api/v1/widget/ask",
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      answer: "Ships in 2 days.",
      cached: true,
      isMerchantApproved: false,
      logId: "log_1",
    });
  });

  it("generates AI answer on cache miss and saves cache when not fallback", async () => {
    mocks.authenticateSdkTenant.mockResolvedValue({
      ok: true,
      tenant: {
        id: "t1",
        planTier: "PRO",
        supportEmail: "help@store.com",
        shop: {
          id: "s1",
          policyContext: { shippingPolicy: "Free over $50" },
          widgetConfig: { customInstructions: "Be concise." },
        },
      },
    });
    mocks.lookupCachedAnswer.mockResolvedValue({
      hit: false,
      questionHash: "h2",
    });
    mocks.prisma.productContext.findUnique.mockResolvedValue({
      title: "Trail Shoe",
      descriptionText: "Waterproof",
      variantsSummary: "US 10: $120",
    });
    mocks.generateGroundedAnswer.mockResolvedValue({
      answer: "Yes, it is waterproof.",
      wasFallback: false,
      inputTokens: 100,
      outputTokens: 20,
      model: "gemini-2.5-flash-lite",
    });
    mocks.retrieveKnowledgeContext.mockResolvedValue([
      { content: "Size M fits 38-40 inch chest.", sourceRef: "size-chart.pdf" },
    ]);
    mocks.prisma.questionLog.create.mockResolvedValue({ id: "log_2" });

    const req = new Request("https://app.example.com/api/v1/widget/ask", {
      method: "POST",
      body: JSON.stringify({
        productId: "456",
        variantId: "999",
        question: "Is it waterproof?",
        locale: "fr",
      }),
    });
    const res = await askAction({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/api/v1/widget/ask",
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.cached).toBe(false);
    expect(body.answer).toBe("Yes, it is waterproof.");
    expect(mocks.saveCachedAnswer).toHaveBeenCalledTimes(1);
    expect(mocks.retrieveKnowledgeContext).toHaveBeenCalledWith(
      "t1",
      "gid://shopify/Product/456",
      "Is it waterproof?",
    );
    expect(mocks.generateGroundedAnswer).toHaveBeenCalledWith(
      expect.objectContaining({
        locale: "fr",
        storePagesContext: expect.stringContaining("Size M fits 38-40 inch chest."),
      }),
    );
  });

  it("handles PATCH helpfulness votes and rejects invalid feedback payloads", async () => {
    mocks.authenticateSdkTenant.mockResolvedValue({
      ok: true,
      origin: "https://store.example.com",
      tenant: { id: "t1", shop: { id: "s1" } },
    });
    mocks.prisma.questionLog.updateMany.mockResolvedValue({ count: 1 });

    const okReq = new Request("https://app.example.com/api/v1/widget/ask", {
      method: "PATCH",
      body: JSON.stringify({ logId: "log_1", helpfulVote: 1 }),
    });
    const okRes = await askAction({
      request: okReq,
      params: {},
      context: {},
      url: new URL(okReq.url),
      pattern: "/api/v1/widget/ask",
    });
    expect(okRes.status).toBe(200);
    expect(mocks.prisma.questionLog.updateMany).toHaveBeenCalledWith({
      where: { id: "log_1", shopId: "s1", helpfulVote: null },
      data: { helpfulVote: 1 },
    });

    const badReq = new Request("https://app.example.com/api/v1/widget/ask", {
      method: "PATCH",
      body: JSON.stringify({ logId: "log_1", helpfulVote: 5 }),
    });
    const badRes = await askAction({
      request: badReq,
      params: {},
      context: {},
      url: new URL(badReq.url),
      pattern: "/api/v1/widget/ask",
    });
    expect(badRes.status).toBe(400);
  });
});
