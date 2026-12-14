import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authenticateAdmin: vi.fn(),
  ensureShopRecord: vi.fn(),
  questionLogFindMany: vi.fn(),
  orderAttributionFindMany: vi.fn(),
}));

vi.mock("../../shopify.server", () => ({
  authenticate: { admin: mocks.authenticateAdmin },
}));
vi.mock("../../services/billing.server", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../services/billing.server")>();
  return {
    ...actual,
    ensureShopRecord: mocks.ensureShopRecord,
  };
});
vi.mock("../../services/auth.server", () => ({
  requireDashboardAuth: vi.fn(),
}));
vi.mock("../../services/objection-intelligence.server", () => ({
  buildObjectionReport: vi.fn().mockResolvedValue({ clusters: [] }),
}));
vi.mock("../../db.server", () => ({
  default: {
    questionLog: { findMany: mocks.questionLogFindMany },
    orderAttribution: { findMany: mocks.orderAttributionFindMany },
    shop: { findFirst: vi.fn() },
  },
}));

import { escapeCsvCell, loader } from "../app.export.$type";

describe("app.export.$type", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticateAdmin.mockResolvedValue({
      session: { shop: "demo.myshopify.com" },
    });
    mocks.ensureShopRecord.mockResolvedValue({ id: "shop_1", planTier: "GROWTH" });
  });

  it("neutralizes CSV formula injection prefixes", () => {
    expect(escapeCsvCell("=CMD('calc')")).toBe("'=CMD('calc')");
    expect(escapeCsvCell("+1234")).toBe("'+1234");
    expect(escapeCsvCell("-100")).toBe("'-100");
    expect(escapeCsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(escapeCsvCell('Hello, "World"')).toBe('"Hello, ""World"""');
  });

  it("streams CSV with UTF-8 BOM and security headers for questions", async () => {
    mocks.questionLogFindMany
      .mockResolvedValueOnce([
        {
          id: "q1",
          createdAt: new Date("2026-12-06T00:00:00Z"),
          shopifyProductId: "gid://shopify/Product/1",
          productTitle: "Jacket",
          questionText: "=malicious()",
          answerText: "₹4,999",
          wasCacheHit: true,
          helpfulVote: 1,
          wasFallback: false,
          latencyMs: 12,
        },
      ])
      .mockResolvedValueOnce([]);

    const req = new Request(
      "https://app.test/app/export/questions?format=csv&days=30",
    );
    const res = await loader({
      request: req,
      params: { type: "questions" },
      context: {},
      url: new URL(req.url),
      pattern: "/app/export/:type",
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/csv");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");

    const buf = new Uint8Array(await res.arrayBuffer());
    expect(Array.from(buf.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(buf);
    expect(text).toContain("'=malicious()");
    expect(text).toContain("₹4,999");
  });

  it("streams valid JSON array for attribution export", async () => {
    mocks.orderAttributionFindMany
      .mockResolvedValueOnce([
        {
          id: "oa1",
          createdAt: new Date("2026-12-06T00:00:00Z"),
          orderNumber: "#1001",
          currencyCode: "INR",
          totalPrice: 4999,
          channel: "WEB",
          attributedProductIds: '["1"]',
        },
      ])
      .mockResolvedValueOnce([]);

    const req = new Request(
      "https://app.test/app/export/attribution?format=json&days=90",
    );
    const res = await loader({
      request: req,
      params: { type: "attribution" },
      context: {},
      url: new URL(req.url),
      pattern: "/app/export/:type",
    });

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toHaveLength(1);
    expect(json[0].orderNumber).toBe("#1001");
  });
});
