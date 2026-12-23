import { beforeEach, describe, expect, it, vi } from "vitest";

const mockPrisma = {
  tenant: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  shop: {
    findMany: vi.fn(),
    updateMany: vi.fn(),
  },
  auditLog: {
    create: vi.fn(),
  },
  $executeRaw: vi.fn(),
  $transaction: vi.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
};

vi.mock("../../db.server", () => ({
  default: mockPrisma,
}));

describe("Standalone trial expiry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects expired standalone TRIALING tenant in reserveCredit and marks it PAUSED", async () => {
    const pastDate = new Date(Date.now() - 60_000);
    mockPrisma.tenant.findUnique.mockResolvedValue({
      id: "tenant_trial_expired",
      planTier: "PRO",
      monthlyQuestionCap: 3000,
      monthlyQuestionsUsed: 5,
      billingCycleStart: new Date(),
      overageEnabled: false,
      subscriptionStatus: "TRIALING",
      graceEndsAt: pastDate,
      paymentProvider: "STRIPE",
      shop: null,
    });
    mockPrisma.tenant.update.mockResolvedValue({
      id: "tenant_trial_expired",
      subscriptionStatus: "PAUSED",
    });

    const { resolveExecutionMode } = await import("../quota.server");
    const result = await resolveExecutionMode("tenant_trial_expired", 1);

    expect(result.mode).toBe("DISABLED");
    expect(mockPrisma.tenant.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "tenant_trial_expired" },
        data: expect.objectContaining({
          subscriptionStatus: "PAUSED",
        }),
      }),
    );
  });

  it("does not expire ACTIVE standalone tenant even if graceEndsAt is in the past", async () => {
    const pastDate = new Date(Date.now() - 60_000);
    mockPrisma.tenant.findUnique.mockResolvedValue({
      id: "tenant_active",
      planTier: "PRO",
      monthlyQuestionCap: 3000,
      monthlyQuestionsUsed: 5,
      billingCycleStart: new Date(),
      overageEnabled: false,
      subscriptionStatus: "ACTIVE",
      graceEndsAt: pastDate,
      paymentProvider: "STRIPE",
      shop: null,
    });
    mockPrisma.$executeRaw.mockResolvedValue(1);

    const { resolveExecutionMode } = await import("../quota.server");
    const result = await resolveExecutionMode("tenant_active", 1);

    expect(result.mode).toBe("FULL_AI");
    expect(mockPrisma.tenant.update).not.toHaveBeenCalled();
  });

  it("expires standalone TRIALING tenants in runBillingMaintenance while excluding SHOPIFY", async () => {
    mockPrisma.tenant.findMany.mockResolvedValueOnce([]);
    mockPrisma.shop.findMany.mockResolvedValue([]);
    mockPrisma.shop.updateMany.mockResolvedValue({ count: 0 });
    mockPrisma.tenant.findMany.mockResolvedValueOnce([{ id: "tenant_expired_trial" }]);
    mockPrisma.tenant.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.auditLog.create.mockResolvedValue({});

    const { runBillingMaintenance } = await import("../billing.server");
    await runBillingMaintenance();

    expect(mockPrisma.tenant.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          subscriptionStatus: { in: ["PAST_DUE", "TRIALING"] },
        }),
        data: expect.objectContaining({
          subscriptionStatus: "PAUSED",
          graceEndsAt: null,
        }),
      }),
    );
  });
});
