import { describe, expect, it, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  webhookAuth: vi.fn(),
  shopFindUnique: vi.fn(),
  chatSessionFindFirst: vi.fn(),
  questionFindMany: vi.fn(),
  orderUpsert: vi.fn(),
}));

vi.mock("../../shopify.server", () => ({
  authenticate: { webhook: mocks.webhookAuth },
}));

vi.mock("../../db.server", () => ({
  default: {
    shop: { findUnique: mocks.shopFindUnique },
    chatSession: { findFirst: mocks.chatSessionFindFirst },
    questionLog: { findMany: mocks.questionFindMany },
    orderAttribution: { upsert: mocks.orderUpsert },
  },
}));

vi.mock("../../utils/webhook-dedup.server", () => ({
  withWebhookClaim: async (_req: Request, _topic: string, _shop: string, fn: () => Promise<Response>) => fn(),
}));

import { action } from "../webhooks.orders.create";

describe("webhooks.orders.create session-scoped attribution", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.shopFindUnique.mockResolvedValue({ id: "shop_1" });
    mocks.chatSessionFindFirst.mockResolvedValue({ id: "sess_abc" });
    mocks.questionFindMany.mockResolvedValue([{ shopifyProductId: "gid://shopify/Product/1" }]);
  });

  it("does not attribute order when no shopper session is present", async () => {
    mocks.webhookAuth.mockResolvedValue({
      shop: "test.myshopify.com",
      topic: "ORDERS_CREATE",
      payload: {
        id: 101,
        total_price: "50.00",
        currency: "EUR",
        line_items: [{ product_id: 1 }],
      },
    });
    const res = await action({ request: new Request("https://app.test/webhooks/orders/create", { method: "POST" }), params: {}, context: {} } as never);
    expect(res.status).toBe(200);
    expect(mocks.orderUpsert).not.toHaveBeenCalled();
  });

  it("attributes order using order currency when shopper session matches", async () => {
    mocks.webhookAuth.mockResolvedValue({
      shop: "test.myshopify.com",
      topic: "ORDERS_CREATE",
      payload: {
        id: 102,
        total_price: "75.00",
        currency: "EUR",
        note_attributes: [{ name: "gimik_session_id", value: "sess_abc" }],
        line_items: [{ product_id: 1 }],
      },
    });
    const res = await action({ request: new Request("https://app.test/webhooks/orders/create", { method: "POST" }), params: {}, context: {} } as never);
    expect(res.status).toBe(200);
    expect(mocks.questionFindMany).toHaveBeenCalled();
    expect(mocks.orderUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ currencyCode: "EUR", totalPrice: 75 }),
      }),
    );
  });
});
