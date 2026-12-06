import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
}));

vi.mock("../../db.server", () => ({
  default: {
    processedWebhook: { create: mocks.create },
  },
}));

import { isDuplicateWebhook } from "../webhook-dedup.server";

describe("isDuplicateWebhook", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns false when x-shopify-webhook-id header is missing", async () => {
    const req = new Request("https://example.com/webhooks/products/update", {
      method: "POST",
    });
    expect(await isDuplicateWebhook(req, "products/update", "shop.myshopify.com")).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("records new webhook ID and returns false", async () => {
    mocks.create.mockResolvedValue({ id: "wh_1" });
    const req = new Request("https://example.com/webhooks/products/update", {
      method: "POST",
      headers: { "x-shopify-webhook-id": "wh_1" },
    });
    expect(await isDuplicateWebhook(req, "products/update", "shop.myshopify.com")).toBe(false);
    expect(mocks.create).toHaveBeenCalledWith({
      data: {
        id: "wh_1",
        topic: "products/update",
        shopDomain: "shop.myshopify.com",
      },
    });
  });

  it("returns true on Prisma P2002 unique constraint violation", async () => {
    mocks.create.mockRejectedValue({ code: "P2002" });
    const req = new Request("https://example.com/webhooks/products/update", {
      method: "POST",
      headers: { "x-shopify-webhook-id": "wh_dup" },
    });
    expect(await isDuplicateWebhook(req, "products/update", "shop.myshopify.com")).toBe(true);
  });

  it("fails open (returns false) on unexpected DB errors", async () => {
    mocks.create.mockRejectedValue(new Error("DB connection lost"));
    const req = new Request("https://example.com/webhooks/products/update", {
      method: "POST",
      headers: { "x-shopify-webhook-id": "wh_err" },
    });
    expect(await isDuplicateWebhook(req, "products/update", "shop.myshopify.com")).toBe(false);
  });
});
