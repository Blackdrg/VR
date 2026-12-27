import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  create: vi.fn(),
}));

vi.mock("../../db.server", () => ({
  default: {
    processedWebhook: {
      findUnique: mocks.findUnique,
      create: mocks.create,
    },
  },
}));

import { isDuplicateWebhook, markWebhookProcessed } from "../webhook-dedup.server";

describe("isDuplicateWebhook & markWebhookProcessed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns false when x-shopify-webhook-id header is missing", async () => {
    const req = new Request("https://example.com/webhooks/products/update", {
      method: "POST",
    });
    expect(await isDuplicateWebhook(req, "products/update", "shop.myshopify.com")).toBe(false);
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });

  it("returns false when webhook ID is not yet recorded, and markWebhookProcessed records it", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.create.mockResolvedValue({ id: "wh_1" });
    const req = new Request("https://example.com/webhooks/products/update", {
      method: "POST",
      headers: { "x-shopify-webhook-id": "wh_1" },
    });
    expect(await isDuplicateWebhook(req, "products/update", "shop.myshopify.com")).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();

    await markWebhookProcessed(req, "products/update", "shop.myshopify.com");
    expect(mocks.create).toHaveBeenCalledWith({
      data: {
        id: "wh_1",
        topic: "products/update",
        shopDomain: "shop.myshopify.com",
        status: "done",
      },
    });
  });

  it("returns true when webhook ID already exists", async () => {
    mocks.findUnique.mockResolvedValue({ id: "wh_dup" });
    const req = new Request("https://example.com/webhooks/products/update", {
      method: "POST",
      headers: { "x-shopify-webhook-id": "wh_dup" },
    });
    expect(await isDuplicateWebhook(req, "products/update", "shop.myshopify.com")).toBe(true);
  });

  it("fails open (returns false) on unexpected DB errors", async () => {
    mocks.findUnique.mockRejectedValue(new Error("DB connection lost"));
    const req = new Request("https://example.com/webhooks/products/update", {
      method: "POST",
      headers: { "x-shopify-webhook-id": "wh_err" },
    });
    expect(await isDuplicateWebhook(req, "products/update", "shop.myshopify.com")).toBe(false);
  });
});
