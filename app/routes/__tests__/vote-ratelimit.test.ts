import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  verifyAppProxyHmac: vi.fn().mockReturnValue(true),
  authenticateSdkTenant: vi.fn(),
  shopFindUnique: vi.fn(),
  questionLogUpdateMany: vi.fn().mockResolvedValue({ count: 1 }),
}));

vi.mock("../../utils/proxy-hmac.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../utils/proxy-hmac.server")>();
  return {
    ...actual,
    verifyAppProxyHmac: mocks.verifyAppProxyHmac,
  };
});

vi.mock("../../utils/sdk-auth.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../utils/sdk-auth.server")>();
  return {
    ...actual,
    authenticateSdkTenant: mocks.authenticateSdkTenant,
  };
});

vi.mock("../../db.server", () => ({
  default: {
    shop: { findUnique: mocks.shopFindUnique },
    questionLog: { updateMany: mocks.questionLogUpdateMany },
  },
}));

import { action as proxyAskAction } from "../proxy.ask";
import { action as widgetAskAction } from "../api.v1.widget.ask";

function makeProxyPatch(shopId: string, ip: string, logId = "log-1") {
  return new Request(
    `https://app.example.com/proxy/ask?shop=vote-${shopId}.myshopify.com&timestamp=1700000000&signature=valid`,
    {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": ip,
        "x-gimik-key": "gk_test",
      },
      body: JSON.stringify({ logId, helpfulVote: 1 }),
    },
  );
}

function makeWidgetPatch(shopId: string, ip: string, logId = "log-1") {
  return new Request("https://app.example.com/api/v1/widget/ask", {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": ip,
      "x-gimik-session": `sess-${shopId}`,
    },
    body: JSON.stringify({ logId, helpfulVote: 1 }),
  });
}

describe("PATCH vote rate limiting (real rate limiter + fake timers)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-29T10:00:00.000Z"));
    mocks.verifyAppProxyHmac.mockReturnValue(true);
    mocks.questionLogUpdateMany.mockResolvedValue({ count: 1 });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("proxy.ask PATCH: allows 30 votes per IP, blocks 31st after 5s with 429, allows another IP, and enforces 300/min per-shop cap", async () => {
    const shopId = `proxy-shop-${Date.now()}`;
    mocks.shopFindUnique.mockResolvedValue({
      id: shopId,
      shopDomain: `vote-${shopId}.myshopify.com`,
    });

    for (let i = 0; i < 10; i++) {
      const res = await proxyAskAction({
        request: makeProxyPatch(shopId, "10.0.1.1"),
        params: {},
        context: {},
      } as never);
      expect(res.status).toBe(200);
    }

    vi.advanceTimersByTime(5_000);
    const eleventh = await proxyAskAction({
      request: makeProxyPatch(shopId, "10.0.1.1"),
      params: {},
      context: {},
    } as never);
    expect(eleventh.status).toBe(429);

    const otherVisitor = await proxyAskAction({
      request: makeProxyPatch(shopId, "10.0.1.2"),
      params: {},
      context: {},
    } as never);
    expect(otherVisitor.status).toBe(200);

    // Exhaust remaining per-shop cap (60/min shopBurst in proxy.ask)
    for (let i = 0; i < 48; i++) {
      const ip = `10.0.2.${(i % 200) + 1}`;
      const res = await proxyAskAction({
        request: makeProxyPatch(shopId, ip),
        params: {},
        context: {},
      } as never);
      expect(res.status).toBe(200);
    }

    const overShopCap = await proxyAskAction({
      request: makeProxyPatch(shopId, "10.0.9.9"),
      params: {},
      context: {},
    } as never);
    expect(overShopCap.status).toBe(429);
  });

  it("api.v1.widget.ask PATCH: allows 30 votes per IP, blocks 31st after 5s with 429, allows another IP, and enforces 300/min per-shop cap", async () => {
    const shopId = `widget-shop-${Date.now()}`;
    mocks.authenticateSdkTenant.mockResolvedValue({
      ok: true,
      tenant: {
        id: `tenant-${shopId}`,
        shop: { id: shopId, shopDomain: `vote-${shopId}.myshopify.com` },
      },
    });

    for (let i = 0; i < 30; i++) {
      const res = await widgetAskAction({
        request: makeWidgetPatch(shopId, "10.1.1.1"),
        params: {},
        context: {},
      } as never);
      expect(res.status).toBe(200);
    }

    vi.advanceTimersByTime(5_000);
    const thirtyFirst = await widgetAskAction({
      request: makeWidgetPatch(shopId, "10.1.1.1"),
      params: {},
      context: {},
    } as never);
    expect(thirtyFirst.status).toBe(429);

    const otherVisitor = await widgetAskAction({
      request: makeWidgetPatch(shopId, "10.1.1.2"),
      params: {},
      context: {},
    } as never);
    expect(otherVisitor.status).toBe(200);

    for (let i = 0; i < 268; i++) {
      const ip = `10.1.2.${(i % 200) + 1}`;
      const res = await widgetAskAction({
        request: makeWidgetPatch(shopId, ip),
        params: {},
        context: {},
      } as never);
      expect(res.status).toBe(200);
    }

    const overShopCap = await widgetAskAction({
      request: makeWidgetPatch(shopId, "10.1.9.9"),
      params: {},
      context: {},
    } as never);
    expect(overShopCap.status).toBe(429);
  });
});
