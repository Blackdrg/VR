import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  verifyAppProxyHmac: vi.fn(),
  ensureShopRecord: vi.fn(),
  faqCacheFindMany: vi.fn(),
}));

vi.mock("../../utils/proxy-hmac.server", () => ({
  verifyAppProxyHmac: mocks.verifyAppProxyHmac,
}));
vi.mock("../../services/billing.server", () => ({
  ensureShopRecord: mocks.ensureShopRecord,
  isPaidPlanTier: (tier?: string | null) =>
    tier === "PRO" || tier === "GROWTH" || tier === "ENTERPRISE",
}));
vi.mock("../../db.server", () => ({
  default: {
    faqCache: { findMany: mocks.faqCacheFindMany },
  },
}));

import { loader } from "../proxy.config";

describe("proxy.config loader", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyAppProxyHmac.mockReturnValue(true);
  });

  it("rejects invalid HMAC with 401", async () => {
    mocks.verifyAppProxyHmac.mockReturnValue(false);
    const req = new Request("https://example.com/proxy/config?shop=test.myshopify.com");
    const res = await loader({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/proxy/config",
    });
    expect(res.status).toBe(401);
  });

  it("returns 400 when shop query param is missing", async () => {
    const req = new Request("https://example.com/proxy/config");
    const res = await loader({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/proxy/config",
    });
    expect(res.status).toBe(400);
  });

  it("returns default config and topFaqs when productId is supplied", async () => {
    mocks.ensureShopRecord.mockResolvedValue({
      id: "shop_1",
      planTier: "PRO",
      widgetConfig: null,
    });
    mocks.faqCacheFindMany.mockResolvedValue([
      { originalQuestion: "Washable?", answerText: "Yes, cold wash." },
    ]);

    const req = new Request(
      "https://example.com/proxy/config?shop=test.myshopify.com&productId=42",
    );
    const res = await loader({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/proxy/config",
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("max-age=15");
    const body = await res.json();
    expect(body.isEnabled).toBe(true);
    expect(body.quickChips).toEqual([
      "Shipping time?",
      "Return policy?",
      "Size & fit?",
    ]);
    expect(body.topFaqs).toHaveLength(1);
  });
});
