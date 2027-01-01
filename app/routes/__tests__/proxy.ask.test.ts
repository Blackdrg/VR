import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  verifyAppProxyHmac: vi.fn(),
  getClientIp: vi.fn(),
  checkRateLimitAsync: vi.fn(),
  checkShopQuota: vi.fn(),
  incrementShopUsage: vi.fn(),
  recordTenantUsageDaily: vi.fn(),
  retrieveKnowledgeContext: vi.fn(),
  lookupCachedAnswer: vi.fn(),
  saveCachedAnswer: vi.fn(),
  generateGroundedAnswer: vi.fn(),
  prisma: {
    shop: { findUnique: vi.fn() },
    productContext: { findUnique: vi.fn() },
    questionLog: {
      create: vi.fn(),
      updateMany: vi.fn(),
      findFirst: vi.fn(),
    },
    atcEvent: { create: vi.fn() },
  },
}));

vi.mock("../../utils/proxy-hmac.server", () => ({
  verifyAppProxyHmac: mocks.verifyAppProxyHmac,
  getClientIp: mocks.getClientIp,
}));
vi.mock("../../services/ratelimit.server", () => ({
  checkRateLimitAsync: mocks.checkRateLimitAsync,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }),
  checkDailyTenantLlmCircuitBreaker: vi
    .fn()
    .mockResolvedValue({ allowed: true, count: 1, limit: 1000 }),
}));
vi.mock("../../services/billing.server", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../services/billing.server")>();
  return {
    ...actual,
    checkShopQuota: mocks.checkShopQuota,
    incrementShopUsage: mocks.incrementShopUsage,
    recordTenantUsageDaily: mocks.recordTenantUsageDaily,
  };
});
vi.mock("../../services/knowledge-ingest.server", () => ({
  retrieveKnowledgeContext: mocks.retrieveKnowledgeContext,
}));
vi.mock("../../services/cache.server", () => ({
  lookupCachedAnswer: mocks.lookupCachedAnswer,
  saveCachedAnswer: mocks.saveCachedAnswer,
}));
vi.mock("../../services/ai.server", () => ({
  generateGroundedAnswer: mocks.generateGroundedAnswer,
  deriveAnswerSource: () => "Product Details",
}));
vi.mock("../../db.server", () => ({ default: mocks.prisma }));

import { action } from "../proxy.ask";

function makeRequest(method: string, body: unknown) {
  return new Request(
    "https://example.com/proxy/ask?shop=test.myshopify.com&signature=abc",
    {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
}

function callAction(method: string, body: unknown) {
  const request = makeRequest(method, body);
  return action({
    request,
    params: {},
    context: {},
    url: new URL(request.url),
    pattern: "/proxy/ask",
  });
}

describe("proxy.ask action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyAppProxyHmac.mockReturnValue(true);
    mocks.getClientIp.mockReturnValue("1.2.3.4");
    mocks.checkRateLimitAsync.mockResolvedValue({
      allowed: true,
      remaining: 9,
      resetMs: 60_000,
    });
  });

  it("rejects invalid HMAC with 401", async () => {
    mocks.verifyAppProxyHmac.mockReturnValue(false);
    const res = await callAction("POST", { productId: "123", question: "Hi?" });
    expect(res.status).toBe(401);
  });

  it("enforces rate limit on all proxy mutations including PATCH", async () => {
    mocks.checkRateLimitAsync.mockResolvedValue({
      allowed: false,
      remaining: 0,
      resetMs: 30_000,
    });
    const res = await callAction("PATCH", { logId: "log1", helpfulVote: 1 });
    expect(res.status).toBe(429);
  });

  it("does not increment usage when AI returns a fallback answer", async () => {
    mocks.checkShopQuota.mockResolvedValue({
      allowed: true,
      limitReached: false,
      fallbackEmail: "help@test.com",
      shop: {
        id: "shop1",
        planTier: "FREE",
        policyContext: null,
        widgetConfig: null,
      },
    });
    mocks.lookupCachedAnswer.mockResolvedValue({
      hit: false,
      questionHash: "hash1",
      normalized: "unknown question",
    });
    mocks.prisma.productContext.findUnique.mockResolvedValue(null);
    mocks.generateGroundedAnswer.mockResolvedValue({
      answer: "Please contact help@test.com",
      wasFallback: true,
    });
    mocks.prisma.questionLog.create.mockResolvedValue({ id: "log-fallback" });

    const res = await callAction("POST", {
      productId: "123",
      question: "Unknown question?",
    });
    const json = (await res.json()) as { wasFallback: boolean };

    expect(res.status).toBe(200);
    expect(json.wasFallback).toBe(true);
    expect(mocks.saveCachedAnswer).not.toHaveBeenCalled();
    expect(mocks.incrementShopUsage).not.toHaveBeenCalled();
  });

  it("records atc_attribution only for GROWTH shops with a recent question log", async () => {
    mocks.prisma.shop.findUnique.mockResolvedValue({
      id: "shop1",
      planTier: "FREE",
    });
    const freeRes = await callAction("POST", {
      action: "atc_attribution",
      productId: "123",
    });
    expect((await freeRes.json()) as { skipped?: boolean }).toEqual({
      ok: true,
      skipped: true,
    });
    expect(mocks.prisma.atcEvent.create).not.toHaveBeenCalled();

    mocks.prisma.shop.findUnique.mockResolvedValue({
      id: "shop2",
      planTier: "GROWTH",
    });
    mocks.prisma.questionLog.findFirst.mockResolvedValue({ id: "q1" });
    const growthRes = await callAction("POST", {
      action: "atc_attribution",
      productId: "123",
    });
    expect((await growthRes.json()) as { ok: boolean }).toEqual({ ok: true });
    expect(mocks.prisma.atcEvent.create).toHaveBeenCalledTimes(1);
  });

  it("passes selected variant context and logs token/model telemetry on cache miss", async () => {
    mocks.checkShopQuota.mockResolvedValue({
      allowed: true,
      limitReached: false,
      fallbackEmail: "help@test.com",
      shop: {
        id: "shop1",
        tenantId: "tenant1",
        planTier: "PRO",
        policyContext: null,
        widgetConfig: null,
      },
    });
    mocks.retrieveKnowledgeContext.mockResolvedValue([
      { content: "Machine wash cold only.", sourceRef: "care-guide.pdf" },
    ]);
    mocks.lookupCachedAnswer.mockResolvedValue({
      hit: false,
      questionHash: "hash-v2",
      normalized: "is this in stock",
    });
    mocks.prisma.productContext.findUnique.mockResolvedValue({
      title: "Classic Tee",
      descriptionText: "Cotton tee",
      variantsSummary: "M / Black: USD 25.00 (In stock)",
      variantsJson: JSON.stringify([
        {
          id: "gid://shopify/ProductVariant/999",
          title: "M / Black",
          price: "25.00",
          availableForSale: true,
        },
      ]),
      tags: null,
      metafieldsSummary: null,
    });
    mocks.generateGroundedAnswer.mockResolvedValue({
      answer: "Yes, M / Black is in stock for $25.00.",
      wasFallback: false,
      inputTokens: 320,
      outputTokens: 18,
      model: "gemini-2.5-flash-lite",
    });
    mocks.prisma.questionLog.create.mockResolvedValue({ id: "log-1" });

    const res = await callAction("POST", {
      productId: "123",
      variantId: "999",
      question: "Is this in stock?",
    });

    expect(res.status).toBe(200);
    expect(mocks.retrieveKnowledgeContext).toHaveBeenCalledWith(
      "tenant1",
      "gid://shopify/Product/123",
      "Is this in stock?",
    );
    expect(mocks.recordTenantUsageDaily).toHaveBeenCalledWith({
      tenantId: "tenant1",
      inputTokens: 320,
      outputTokens: 18,
      aiCredits: 1,
    });
    expect(mocks.generateGroundedAnswer).toHaveBeenCalledWith(
      expect.objectContaining({
        selectedVariantSummary: "M / Black — Price: 25.00 (In stock)",
        storePagesContext: expect.stringContaining("Machine wash cold only."),
      }),
    );
    expect(mocks.prisma.questionLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        inputTokens: 320,
        outputTokens: 18,
        model: "gemini-2.5-flash-lite",
      }),
    });
  });
});
