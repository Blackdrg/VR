import { describe, expect, it, vi, beforeEach } from "vitest";

const mockFindMany = vi.fn();
const mockUpdate = vi.fn();
const mockAdmin = vi.fn();
const mockUpdateShopPlanTier = vi.fn();

vi.mock("../../db.server", () => ({
  default: {
    auditLog: {
      findMany: (...args: unknown[]) => mockFindMany(...args),
      update: (...args: unknown[]) => mockUpdate(...args),
    },
  },
}));

vi.mock("../../shopify.server", () => ({
  unauthenticated: {
    admin: (...args: unknown[]) => mockAdmin(...args),
  },
}));

vi.mock("../billing.server", () => ({
  resolvePlanFromName: (name?: string) => (name?.includes("Pro") ? "PRO" : null),
  updateShopPlanTier: (...args: unknown[]) => mockUpdateShopPlanTier(...args),
}));

import { processDeferredSubscriptionChecks } from "../deferred-billing.server";

describe("processDeferredSubscriptionChecks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("pauses shop when no active subscriptions remain", async () => {
    mockFindMany.mockResolvedValue([
      { id: "log_1", shopId: "shop_1", resource: "test.myshopify.com" },
    ]);
    mockAdmin.mockResolvedValue({
      admin: {
        graphql: vi.fn().mockResolvedValue({
          json: async () => ({
            data: { currentAppInstallation: { activeSubscriptions: [] } },
          }),
        }),
      },
    });

    const result = await processDeferredSubscriptionChecks();

    expect(result).toEqual({ processed: 1, paused: 1, errors: 0 });
    expect(mockUpdateShopPlanTier).toHaveBeenCalledWith("shop_1", "PAUSED");
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "log_1" },
      data: { action: "SUBSCRIPTION_CHECK_PROCESSED" },
    });
  });

  it("updates planTier when an active subscription is found", async () => {
    mockFindMany.mockResolvedValue([
      { id: "log_2", shopId: "shop_2", resource: "pro.myshopify.com" },
    ]);
    mockAdmin.mockResolvedValue({
      admin: {
        graphql: vi.fn().mockResolvedValue({
          json: async () => ({
            data: {
              currentAppInstallation: {
                activeSubscriptions: [{ id: "sub_1", name: "Pro Plan", status: "ACTIVE" }],
              },
            },
          }),
        }),
      },
    });

    const result = await processDeferredSubscriptionChecks();

    expect(result).toEqual({ processed: 1, paused: 0, errors: 0 });
    expect(mockUpdateShopPlanTier).toHaveBeenCalledWith("shop_2", "PRO");
  });

  it("handles API failure without marking check as processed", async () => {
    mockFindMany.mockResolvedValue([
      { id: "log_3", shopId: "shop_3", resource: "err.myshopify.com" },
    ]);
    mockAdmin.mockRejectedValue(new Error("Shopify API 503"));

    const result = await processDeferredSubscriptionChecks();

    expect(result).toEqual({ processed: 0, paused: 0, errors: 1 });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockUpdateShopPlanTier).not.toHaveBeenCalled();
  });

  it("is idempotent on repeat runs once marked processed", async () => {
    mockFindMany.mockResolvedValueOnce([
      { id: "log_4", shopId: "shop_4", resource: "repeat.myshopify.com" },
    ]);
    mockFindMany.mockResolvedValueOnce([]);
    mockAdmin.mockResolvedValue({
      admin: {
        graphql: vi.fn().mockResolvedValue({
          json: async () => ({
            data: { currentAppInstallation: { activeSubscriptions: [] } },
          }),
        }),
      },
    });

    const first = await processDeferredSubscriptionChecks();
    const second = await processDeferredSubscriptionChecks();

    expect(first).toEqual({ processed: 1, paused: 1, errors: 0 });
    expect(second).toEqual({ processed: 0, paused: 0, errors: 0 });
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "log_4" },
      data: { action: "SUBSCRIPTION_CHECK_PROCESSED" },
    });
  });
});
