import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authenticateSdkTenant: vi.fn(),
  checkRateLimitAsync: vi.fn(),
  checkDailyTenantLlmCircuitBreaker: vi.fn(),
  getClientIp: vi.fn(),
  lookupCachedAnswer: vi.fn(),
  saveCachedAnswer: vi.fn(),
  resolveExecutionMode: vi.fn(),
  refundExecutionCredits: vi.fn(),
  retrieveKnowledgeContext: vi.fn(),
  generateGroundedAnswerStream: vi.fn(),
  recordTenantUsageDaily: vi.fn(),
  incrementTenantUsage: vi.fn(),
  prisma: {
    productContext: { findUnique: vi.fn() },
    questionLog: { create: vi.fn() },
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
  checkDailyTenantLlmCircuitBreaker: mocks.checkDailyTenantLlmCircuitBreaker,
}));
vi.mock("../../utils/proxy-hmac.server", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../utils/proxy-hmac.server")>();
  return {
    ...actual,
    getClientIp: mocks.getClientIp,
  };
});
vi.mock("../../services/cache.server", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../services/cache.server")>();
  return {
    ...actual,
    lookupCachedAnswer: mocks.lookupCachedAnswer,
    saveCachedAnswer: mocks.saveCachedAnswer,
  };
});
vi.mock("../../services/quota.server", () => ({
  resolveExecutionMode: mocks.resolveExecutionMode,
  refundExecutionCredits: mocks.refundExecutionCredits,
}));
vi.mock("../../services/knowledge-ingest.server", () => ({
  retrieveKnowledgeContext: mocks.retrieveKnowledgeContext,
}));
vi.mock("../../services/ai.server", () => ({
  generateGroundedAnswerStream: mocks.generateGroundedAnswerStream,
}));
vi.mock("../../services/billing.server", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../services/billing.server")>();
  return {
    ...actual,
    recordTenantUsageDaily: mocks.recordTenantUsageDaily,
    incrementTenantUsage: mocks.incrementTenantUsage,
  };
});
vi.mock("../../db.server", () => ({
  default: mocks.prisma,
}));

import { action } from "../api.v1.widget.ask.stream";

describe("api.v1.widget.ask.stream", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getClientIp.mockReturnValue("1.2.3.4");
    mocks.checkRateLimitAsync.mockResolvedValue({ allowed: true });
    mocks.authenticateSdkTenant.mockResolvedValue({
      ok: true,
      origin: "https://store.example.com",
      tenant: {
        id: "t1",
        planTier: "PRO",
        supportEmail: "help@store.com",
        shop: {
          id: "s1",
          shopDomain: "store.myshopify.com",
          widgetConfig: null,
          policyContext: null,
        },
      },
    });
    mocks.lookupCachedAnswer.mockResolvedValue({
      hit: false,
      questionHash: "qh1",
      normalized: "is it waterproof",
    });
    mocks.prisma.productContext.findUnique.mockResolvedValue({
      title: "Trail Jacket",
      descriptionText: "20,000mm waterproof.",
      variantsSummary: "L — $99",
    });
    mocks.retrieveKnowledgeContext.mockResolvedValue([]);
    mocks.resolveExecutionMode.mockResolvedValue({ mode: "FULL_AI", remaining: 100 });
  });

  it("streams SSE chunks and saves cache on completion", async () => {
    mocks.checkDailyTenantLlmCircuitBreaker.mockResolvedValue({
      allowed: true,
      count: 1,
      limit: 1000,
    });
    mocks.generateGroundedAnswerStream.mockImplementation(async function* () {
      yield { type: "chunk", text: "Yes, " };
      yield { type: "chunk", text: "20,000mm waterproof." };
      yield {
        type: "done",
        answer: "Yes, 20,000mm waterproof.",
        wasFallback: false,
        inputTokens: 100,
        outputTokens: 12,
        model: "gemini-2.5-flash-lite",
      };
    });
    mocks.prisma.questionLog.create.mockResolvedValue({ id: "log_sse_1" });

    const req = new Request("https://app.example.com/api/v1/widget/ask/stream", {
      method: "POST",
      body: JSON.stringify({ productId: "123", question: "Is it waterproof?" }),
    });
    const res = await action({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/api/v1/widget/ask/stream",
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/event-stream");
    const text = await res.text();
    expect(text).toContain('"type":"chunk"');
    expect(text).toContain('"type":"done"');
    expect(mocks.saveCachedAnswer).toHaveBeenCalledTimes(1);
  });

  it("refunds credit and emits DAILY_CIRCUIT_BREAKER event when circuit breaker trips", async () => {
    mocks.checkDailyTenantLlmCircuitBreaker.mockResolvedValue({
      allowed: false,
      count: 1001,
      limit: 1000,
    });

    const req = new Request("https://app.example.com/api/v1/widget/ask/stream", {
      method: "POST",
      body: JSON.stringify({ productId: "123", question: "Is it waterproof?" }),
    });
    const res = await action({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/api/v1/widget/ask/stream",
    });
    const text = await res.text();
    expect(text).toContain("DAILY_CIRCUIT_BREAKER");
    expect(mocks.refundExecutionCredits).toHaveBeenCalledWith("t1", 1);
  });
});
