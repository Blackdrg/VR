import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  findUnique: vi.fn(),
  updateMany: vi.fn(),
}));

vi.mock("../../db.server", () => ({
  default: {
    processedWebhook: {
      create: mocks.create,
      findUnique: mocks.findUnique,
      updateMany: mocks.updateMany,
    },
  },
}));

import { claimWebhook, completeWebhookClaim } from "../webhook-dedup.server";

describe("claimWebhook & completeWebhookClaim", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns claimed when x-shopify-webhook-id header is missing", async () => {
    const req = new Request("https://example.com/webhooks/products/update", {
      method: "POST",
    });
    expect(await claimWebhook(req, "products/update", "shop.myshopify.com")).toEqual({
      action: "claimed",
    });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("claims new webhook ID with status=processing and marks done on completion", async () => {
    mocks.create.mockResolvedValue({ id: "wh_1" });
    mocks.updateMany.mockResolvedValue({ count: 1 });
    const req = new Request("https://example.com/webhooks/products/update", {
      method: "POST",
      headers: { "x-shopify-webhook-id": "wh_1" },
    });
    expect(await claimWebhook(req, "products/update", "shop.myshopify.com")).toEqual({
      action: "claimed",
    });
    expect(mocks.create).toHaveBeenCalledWith({
      data: {
        id: "wh_1",
        topic: "products/update",
        shopDomain: "shop.myshopify.com",
        status: "processing",
      },
    });

    await completeWebhookClaim(req, "done");
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: "wh_1" },
      data: { status: "done", updatedAt: expect.any(Date) },
    });
  });

  it("returns duplicate when webhook ID is already done", async () => {
    mocks.create.mockRejectedValue({ code: "P2002" });
    mocks.findUnique.mockResolvedValue({ status: "done", updatedAt: new Date() });
    const req = new Request("https://example.com/webhooks/products/update", {
      method: "POST",
      headers: { "x-shopify-webhook-id": "wh_dup" },
    });
    expect(await claimWebhook(req, "products/update", "shop.myshopify.com")).toEqual({
      action: "duplicate",
    });
  });

  it("fails open (returns claimed) on unexpected DB errors", async () => {
    mocks.create.mockRejectedValue(new Error("DB connection lost"));
    const req = new Request("https://example.com/webhooks/products/update", {
      method: "POST",
      headers: { "x-shopify-webhook-id": "wh_err" },
    });
    expect(await claimWebhook(req, "products/update", "shop.myshopify.com")).toEqual({
      action: "claimed",
    });
  });
});
