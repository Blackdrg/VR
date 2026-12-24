import { beforeEach, describe, expect, it, vi } from "vitest";

const mockPrisma = {
  shop: {
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  tenant: {
    create: vi.fn(),
    update: vi.fn(),
  },
};

vi.mock("../../db.server", () => ({
  default: mockPrisma,
}));

describe("Shopify Tenant linking and sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates and links a Tenant for a new Shopify shop", async () => {
    mockPrisma.shop.findUnique.mockResolvedValue(null);
    mockPrisma.tenant.create.mockResolvedValue({
      id: "tenant_new_1",
      publishableKey: "pk_live_test",
      planTier: "PRO",
      monthlyQuestionCap: 3000,
    });
    mockPrisma.shop.create.mockResolvedValue({
      id: "shop_new_1",
      shopDomain: "fresh-store.myshopify.com",
      tenantId: "tenant_new_1",
      planTier: "PRO",
      monthlyQuestionCap: 3000,
    });

    const { ensureShopRecord } = await import("../billing.server");
    const shop = await ensureShopRecord("fresh-store.myshopify.com");

    expect(mockPrisma.tenant.create).not.toHaveBeenCalled();
    expect(mockPrisma.shop.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          planTier: "PAUSED",
          monthlyQuestionCap: 0,
          tenant: {
            create: expect.objectContaining({
              planTier: "FREE",
              monthlyQuestionCap: 0,
              paymentProvider: "SHOPIFY",
              subscriptionStatus: "PAUSED",
            }),
          },
        }),
      }),
    );
    expect(shop.tenantId).toBe("tenant_new_1");
  });

  it("syncShopSubscription activates TRIALING, activates ACTIVE, pauses cancelled, and ignores GraphQL errors", async () => {
    const { syncShopSubscription } = await import("../billing.server");

    // 1. Trialing -> PRO
    mockPrisma.shop.findUnique.mockResolvedValue({
      id: "shop_1",
      shopDomain: "trial.myshopify.com",
      tenantId: "t_1",
      planTier: "PAUSED",
    });
    mockPrisma.shop.update.mockResolvedValue({ id: "shop_1", tenantId: "t_1" });
    mockPrisma.tenant.update.mockResolvedValue({});

    const trialRes = await syncShopSubscription(
      {
        graphql: async () =>
          new Response(
            JSON.stringify({
              data: {
                currentAppInstallation: {
                  activeSubscriptions: [{ id: "1", name: "Pro", status: "TRIALING" }],
                },
              },
            }),
          ),
      },
      "trial.myshopify.com",
    );
    expect(trialRes).toBe("PRO");

    // 2. Paid ACTIVE -> GROWTH
    mockPrisma.shop.findUnique.mockResolvedValue({
      id: "shop_1",
      shopDomain: "paid.myshopify.com",
      tenantId: "t_1",
      planTier: "PAUSED",
    });
    const paidRes = await syncShopSubscription(
      {
        graphql: async () =>
          new Response(
            JSON.stringify({
              data: {
                currentAppInstallation: {
                  activeSubscriptions: [{ id: "2", name: "Growth", status: "ACTIVE" }],
                },
              },
            }),
          ),
      },
      "paid.myshopify.com",
    );
    expect(paidRes).toBe("GROWTH");

    // 3. Cancelled (empty activeSubscriptions) -> PAUSED
    mockPrisma.shop.findUnique.mockResolvedValue({
      id: "shop_1",
      shopDomain: "cancelled.myshopify.com",
      tenantId: "t_1",
      planTier: "PRO",
    });
    const cancelRes = await syncShopSubscription(
      {
        graphql: async () =>
          new Response(
            JSON.stringify({
              data: { currentAppInstallation: { activeSubscriptions: [] } },
            }),
          ),
      },
      "cancelled.myshopify.com",
    );
    expect(cancelRes).toBe("PAUSED");

    // 4. GraphQL API error -> does NOT pause paying store
    vi.clearAllMocks();
    mockPrisma.shop.findUnique.mockResolvedValue({
      id: "shop_1",
      shopDomain: "err.myshopify.com",
      tenantId: "t_1",
      planTier: "PRO",
    });
    const errRes = await syncShopSubscription(
      {
        graphql: async () => new Response("Internal Server Error", { status: 500 }),
      },
      "err.myshopify.com",
    );
    expect(errRes).toBe("PRO");
    expect(mockPrisma.shop.update).not.toHaveBeenCalled();
  });

  it("does not create a Tenant for standalone-*.local shops", async () => {
    mockPrisma.shop.findUnique.mockResolvedValue(null);
    mockPrisma.shop.create.mockResolvedValue({
      id: "shop_standalone_1",
      shopDomain: "standalone-t1.local",
      tenantId: null,
      planTier: "PRO",
      monthlyQuestionCap: 3000,
    });

    const { ensureShopRecord } = await import("../billing.server");
    await ensureShopRecord("standalone-t1.local");

    expect(mockPrisma.tenant.create).not.toHaveBeenCalled();
  });

  it("syncs Tenant when updateShopPlanTier sets PAUSED", async () => {
    mockPrisma.shop.update.mockResolvedValue({
      id: "shop_1",
      tenantId: "tenant_1",
      planTier: "PAUSED",
      monthlyQuestionCap: 0,
    });
    mockPrisma.tenant.update.mockResolvedValue({
      id: "tenant_1",
      planTier: "FREE",
      monthlyQuestionCap: 0,
      subscriptionStatus: "PAUSED",
    });

    const { updateShopPlanTier } = await import("../billing.server");
    await updateShopPlanTier("shop_1", "PAUSED");

    expect(mockPrisma.tenant.update).toHaveBeenCalledWith({
      where: { id: "tenant_1" },
      data: {
        planTier: "FREE",
        monthlyQuestionCap: 0,
        subscriptionStatus: "PAUSED",
      },
    });
  });
});
