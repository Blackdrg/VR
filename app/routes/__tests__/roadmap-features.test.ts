import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockShopUpdate, mockOrderCount, mockQuestionCount, mockQuestionFindMany } =
  vi.hoisted(() => ({
    mockShopUpdate: vi.fn(),
    mockOrderCount: vi.fn(),
    mockQuestionCount: vi.fn(),
    mockQuestionFindMany: vi.fn(),
  }));

vi.mock("../../db.server", () => ({
  default: {
    productContext: {
      count: vi.fn(async () => 5),
      findMany: vi.fn(async () => []),
    },
    questionLog: {
      count: mockQuestionCount,
      findMany: mockQuestionFindMany,
    },
    orderAttribution: {
      aggregate: vi.fn(async () => ({ _sum: { totalPrice: 0 } })),
      count: mockOrderCount,
      findFirst: vi.fn(async () => null),
    },
    atcEvent: { count: vi.fn(async () => 0) },
    storeConnection: { count: vi.fn(async () => 1) },
    auditLog: { count: vi.fn(async () => 1) },
    shop: { update: mockShopUpdate },
  },
}));

vi.mock("../../services/objection-intelligence.server", () => ({
  buildObjectionReport: vi.fn(async () => ({ clusters: [] })),
}));

vi.mock("../../services/sync.server", () => ({
  startBackgroundSync: vi.fn(async () => ({ started: true })),
  syncPoliciesIfStale: vi.fn(async () => {}),
}));

const mockCtx = {
  shop: {
    id: "shop_1",
    shopDomain: "demo.myshopify.com",
    syncStatus: "IDLE",
    lastSyncedAt: null,
    reviewDismissed: false,
    widgetConfig: { isEnabled: true },
  },
  admin: null,
  platform: "SHOPIFY" as const,
  role: "OWNER" as const,
  userId: null,
  tenantId: "tenant_1",
  shopDomain: "demo.myshopify.com",
};

vi.mock("../../utils/admin-session.server", () => ({
  resolveAdminContext: vi.fn(async () => mockCtx),
  assertRole: (ctx: { role: string }, allowed: readonly string[]) => {
    if (!allowed.includes(ctx.role)) {
      throw new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 });
    }
  },
}));

import { action, loader } from "../app._index";

describe("Magic-Moment Shopify Review Trigger & SEO/Rescue contracts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCtx.shop.reviewDismissed = false;
  });

  it("never shows review banner on Day 1 (0 orders, 0 answered questions)", async () => {
    mockOrderCount.mockResolvedValue(0);
    mockQuestionCount.mockResolvedValue(0);
    mockQuestionFindMany.mockResolvedValue([]);

    const data = await loader({
      request: new Request("https://app.example.com/app"),
      params: {},
      context: {},
    } as never);

    expect(data.showReviewBanner).toBe(false);
  });

  it("shows review banner when store has >= 1 attributed order", async () => {
    mockOrderCount.mockResolvedValue(1);
    mockQuestionCount.mockResolvedValue(2);
    mockQuestionFindMany.mockResolvedValue([]);

    const data = await loader({
      request: new Request("https://app.example.com/app"),
      params: {},
      context: {},
    } as never);

    expect(data.showReviewBanner).toBe(true);
    expect(data.reviewWinReason).toContain("1 attributed order");
  });

  it("shows review banner when store has >= 20 answered questions and >= 85% helpful rating", async () => {
    mockOrderCount.mockResolvedValue(0);
    mockQuestionCount.mockResolvedValue(22);
    mockQuestionFindMany.mockResolvedValue(
      Array.from({ length: 10 }, (_, i) => ({
        helpfulVote: i < 9 ? 1 : -1,
        wasCacheHit: false,
        createdAt: new Date(),
      })),
    );

    const data = await loader({
      request: new Request("https://app.example.com/app"),
      params: {},
      context: {},
    } as never);

    expect(data.showReviewBanner).toBe(true);
    expect(data.reviewWinReason).toContain("90% helpful rating");
  });

  it("persists reviewDismissed=true when dismissReview action is submitted", async () => {
    const fd = new FormData();
    fd.set("intent", "dismissReview");
    const res = await action({
      request: new Request("https://app.example.com/app", {
        method: "POST",
        body: fd,
      }),
      params: {},
      context: {},
    } as never);

    expect(mockShopUpdate).toHaveBeenCalledWith({
      where: { id: "shop_1" },
      data: { reviewDismissed: true },
    });
    expect(res).toMatchObject({ reviewDismissed: true });
  });

  it("verifies FAQPage JSON-LD and alternative rescue UI in Liquid, widget JS, and SDK", () => {
    const root = path.resolve(process.cwd());
    const liquid = fs.readFileSync(
      path.join(root, "extensions/faq-widget/blocks/faq-box.liquid"),
      "utf8",
    );
    const widgetJs = fs.readFileSync(
      path.join(root, "extensions/faq-widget/assets/faq-widget.js"),
      "utf8",
    );
    const sdkJs = fs.readFileSync(
      path.join(root, "public/sdk/gimik-sdk.js"),
      "utf8",
    );

    expect(liquid).toContain("application/ld+json");
    expect(liquid).toContain("FAQPage");
    expect(liquid).toContain("data-faq-alternatives");

    expect(widgetJs).toContain("FAQPage");
    expect(widgetJs).toContain("data.alternatives");
    expect(widgetJs).toContain("/cart/add.js");

    expect(sdkJs).toContain("FAQPage");
    expect(sdkJs).toContain("renderAlternatives");
    expect(sdkJs).toContain("/cart/add.js");
  });
});
