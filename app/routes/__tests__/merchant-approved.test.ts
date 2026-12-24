import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = {
  authenticateWidgetRequest: vi.fn(),
  lookupCachedAnswer: vi.fn(),
  checkRateLimitAsync: vi.fn(),
  verifyAppProxyHmac: vi.fn(),
  checkShopQuota: vi.fn(),
  findProduct: vi.fn(),
  createLog: vi.fn(),
};

vi.mock("../../db.server", () => ({
  default: {
    productContext: { findUnique: mocks.findProduct },
    questionLog: { create: mocks.createLog },
    tenant: {
      findUnique: vi.fn().mockResolvedValue({
        id: "t1",
        planTier: "PRO",
        subscriptionStatus: "ACTIVE",
        shop: { id: "s1", shopDomain: "demo.myshopify.com", supportEmail: "hi@demo.test" },
      }),
    },
  },
}));

vi.mock("../../utils/sdk-auth.server", () => ({
  authenticateWidgetRequest: mocks.authenticateWidgetRequest,
  authenticateSdkTenant: mocks.authenticateWidgetRequest,
  buildCorsHeaders: vi.fn(() => ({})),
  buildSdkCorsHeaders: vi.fn(() => ({})),
  resolveWidgetOrigin: vi.fn(() => "*"),
}));

vi.mock("../../services/cache.server", () => ({
  lookupCachedAnswer: mocks.lookupCachedAnswer,
  saveCachedAnswer: vi.fn(),
}));

vi.mock("../../services/ratelimit.server", () => ({
  checkRateLimitAsync: mocks.checkRateLimitAsync,
}));

vi.mock("../../utils/proxy-hmac.server", () => ({
  getClientIp: vi.fn(() => "127.0.0.1"),
  verifyAppProxyHmac: mocks.verifyAppProxyHmac,
}));

vi.mock("../../services/billing.server", () => ({
  checkShopQuota: mocks.checkShopQuota,
  getPlanEntitlements: vi.fn(() => ({})),
  incrementShopUsage: vi.fn(),
  recordTenantUsageDaily: vi.fn(),
}));

describe("isMerchantApproved route responses (true & false)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.checkRateLimitAsync.mockResolvedValue({ allowed: true });
    mocks.verifyAppProxyHmac.mockReturnValue(true);
    mocks.findProduct.mockResolvedValue({ id: "p1", title: "Jacket" });
    mocks.createLog.mockResolvedValue({ id: "log_1" });
    mocks.authenticateWidgetRequest.mockResolvedValue({
      ok: true,
      tenantId: "t1",
      tenant: {
        id: "t1",
        planTier: "PRO",
        subscriptionStatus: "ACTIVE",
        shop: { id: "s1", shopDomain: "demo.myshopify.com", supportEmail: "hi@demo.test" },
      },
    });
    mocks.checkShopQuota.mockResolvedValue({
      allowed: true,
      limitReached: false,
      shop: { id: "s1", tenantId: "t1", planTier: "PRO" },
      fallbackEmail: "hi@demo.test",
    });
  });

  it.each([true, false])(
    "api.v1.widget.ask returns isMerchantApproved=%s on cache hit",
    async (approved) => {
      mocks.lookupCachedAnswer.mockResolvedValue({
        hit: true,
        answerText: "Cached answer",
        isMerchantApproved: approved,
        cacheId: "c1",
      });

      const { action } = await import("../api.v1.widget.ask");
      const req = new Request("http://localhost:3000/api/v1/widget/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: "1", question: "Waterproof?" }),
      });

      const res = await action({ request: req, params: {}, context: {} } as never);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.isMerchantApproved).toBe(approved);
    },
  );

  it.each([true, false])(
    "api.v1.widget.ask.stream emits isMerchantApproved=%s in done event on cache hit",
    async (approved) => {
      mocks.lookupCachedAnswer.mockResolvedValue({
        hit: true,
        answerText: "Streamed cached answer",
        isMerchantApproved: approved,
        cacheId: "c1",
      });

      const { action } = await import("../api.v1.widget.ask.stream");
      const req = new Request("http://localhost:3000/api/v1/widget/ask/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: "1", question: "Waterproof?" }),
      });

      const res = await action({ request: req, params: {}, context: {} } as never);
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).toContain(`"isMerchantApproved":${approved}`);
    },
  );

  it.each([true, false])(
    "proxy.ask returns isMerchantApproved=%s on cache hit",
    async (approved) => {
      mocks.lookupCachedAnswer.mockResolvedValue({
        hit: true,
        answerText: "Proxy cached answer",
        isMerchantApproved: approved,
        cacheId: "c1",
      });

      const { action } = await import("../proxy.ask");
      const req = new Request("http://localhost:3000/proxy/ask?shop=demo.myshopify.com", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: "1", question: "Waterproof?" }),
      });

      const res = await action({ request: req, params: {}, context: {} } as never);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.isMerchantApproved).toBe(approved);
    },
  );
});
