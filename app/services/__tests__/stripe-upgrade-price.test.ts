import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    pendingCheckout: {
      deleteMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
    },
  },
}));

vi.mock("../../db.server", () => ({
  default: prismaMock,
}));

import { createStripeCheckoutSession } from "../payment-gateways.server";

describe("Blocker 4: Stripe upgrade changes subscription item price, not just metadata", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.STRIPE_SECRET_KEY = "sk_test_123";
    process.env.STRIPE_PRICE_PRO = "price_pro_123";
    process.env.STRIPE_PRICE_GROWTH = "price_growth_456";
  });

  it("updates items[0][id] and items[0][price] when upgrading existingSubscriptionId", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: "sub_existing_1",
          items: { data: [{ id: "si_item_1" }] },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: "sub_existing_1" }),
      });
    vi.stubGlobal("fetch", fetchMock);

    await createStripeCheckoutSession({
      tenantId: "t1",
      publishableKey: "pk_test_1",
      planTier: "GROWTH",
      successUrl: "https://app.test/ok",
      cancelUrl: "https://app.test/cancel",
      existingSubscriptionId: "sub_existing_1",
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const updateCall = fetchMock.mock.calls[1];
    const body = String(updateCall[1]?.body ?? "");
    expect(body).toContain("items%5B0%5D%5Bid%5D=si_item_1");
    expect(body).toContain("items%5B0%5D%5Bprice%5D=price_growth_456");
  });

  it("throws and never grants plan when GET subscription fails", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({ error: { message: "Stripe error" } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      createStripeCheckoutSession({
        tenantId: "t1",
        publishableKey: "pk_test_1",
        planTier: "GROWTH",
        successUrl: "https://app.test/ok",
        cancelUrl: "https://app.test/cancel",
        existingSubscriptionId: "sub_existing_1",
      }),
    ).rejects.toThrow("Stripe error");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("throws and never grants plan when subscription items list is empty", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ id: "sub_existing_1", items: { data: [] } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      createStripeCheckoutSession({
        tenantId: "t1",
        publishableKey: "pk_test_1",
        planTier: "GROWTH",
        successUrl: "https://app.test/ok",
        cancelUrl: "https://app.test/cancel",
        existingSubscriptionId: "sub_existing_1",
      }),
    ).rejects.toThrow("Failed to load Stripe subscription item");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
