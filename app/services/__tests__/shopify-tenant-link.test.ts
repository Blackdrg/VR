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

    expect(mockPrisma.tenant.create).toHaveBeenCalledTimes(1);
    expect(mockPrisma.tenant.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          planTier: "PRO",
          monthlyQuestionCap: 3000,
          paymentProvider: "SHOPIFY",
          subscriptionStatus: "ACTIVE",
        }),
      }),
    );
    expect(shop.tenantId).toBe("tenant_new_1");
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
