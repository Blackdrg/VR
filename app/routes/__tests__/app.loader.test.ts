import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma, mockAuthenticateAdmin } = vi.hoisted(() => ({
  mockPrisma: {
    shop: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    tenant: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    $transaction: vi.fn(),
  },
  mockAuthenticateAdmin: vi.fn(),
}));

vi.mock("../../db.server", () => ({ default: mockPrisma }));
vi.mock("../../shopify.server", () => ({
  authenticate: { admin: mockAuthenticateAdmin },
}));
vi.mock("../../services/auth.server", () => ({
  requireDashboardAuth: vi.fn().mockResolvedValue(null),
}));
vi.mock("../../utils/auth-context.server", () => ({
  SESSION_COOKIE_NAME: "gimik_session",
}));

import { loader } from "../app";

describe("app.tsx loader subscription sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (fn: (tx: typeof mockPrisma) => unknown) =>
      fn(mockPrisma),
    );
  });

  it("syncs a new subscribed install to active PRO without opening Settings", async () => {
    let currentPlanTier = "PAUSED";
    let currentCap = 0;

    mockPrisma.shop.findUnique.mockImplementation(async () => ({
      id: "shop_1",
      shopDomain: "new-sub.myshopify.com",
      tenantId: "tenant_1",
      planTier: currentPlanTier,
      monthlyQuestionCap: currentCap,
      monthlyQuestionsUsed: 0,
      billingCycleStart: new Date(),
      tenant: {
        id: "tenant_1",
        planTier: currentPlanTier === "PAUSED" ? "FREE" : currentPlanTier,
        monthlyQuestionCap: currentCap,
        subscriptionStatus: currentPlanTier === "PAUSED" ? "PAUSED" : "ACTIVE",
      },
    }));

    mockPrisma.shop.update.mockImplementation(
      async ({ data }: { data: { planTier?: string; monthlyQuestionCap?: number } }) => {
      currentPlanTier = data.planTier ?? currentPlanTier;
      currentCap = data.monthlyQuestionCap ?? currentCap;
      return {
        id: "shop_1",
        tenantId: "tenant_1",
        planTier: currentPlanTier,
        monthlyQuestionCap: currentCap,
      };
    });
    mockPrisma.tenant.findUnique.mockResolvedValue({
      id: "tenant_1",
      planTier: "FREE",
      monthlyQuestionCap: 0,
      subscriptionStatus: "PAUSED",
    });
    mockPrisma.tenant.update.mockResolvedValue({});

    mockAuthenticateAdmin.mockResolvedValue({
      session: { shop: "new-sub.myshopify.com" },
      admin: {
        graphql: vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({
            data: {
              currentAppInstallation: {
                activeSubscriptions: [
                  { id: "sub_1", name: "Gimik Pro", status: "ACTIVE" },
                ],
              },
            },
          }),
        }),
      },
    });

    const request = new Request("https://app.example.com/app?shop=new-sub.myshopify.com&host=abc");
    const result = await loader({ request, params: {}, context: {} } as Parameters<
      typeof loader
    >[0]);

    expect(result.planTier).toBe("PRO");
    expect(result.subscriptionStatus).toBe("ACTIVE");
  });

  it("keeps an unsubscribed install PAUSED with zero cap", async () => {
    mockPrisma.shop.findUnique.mockResolvedValue({
      id: "shop_2",
      shopDomain: "unsub.myshopify.com",
      tenantId: "tenant_2",
      planTier: "PAUSED",
      monthlyQuestionCap: 0,
      monthlyQuestionsUsed: 0,
      billingCycleStart: new Date(),
      tenant: {
        id: "tenant_2",
        planTier: "FREE",
        monthlyQuestionCap: 0,
        subscriptionStatus: "PAUSED",
      },
    });
    mockPrisma.shop.update.mockResolvedValue({
      id: "shop_2",
      tenantId: "tenant_2",
      planTier: "PAUSED",
      monthlyQuestionCap: 0,
    });
    mockPrisma.tenant.findUnique.mockResolvedValue({
      id: "tenant_1",
      planTier: "FREE",
      monthlyQuestionCap: 0,
      subscriptionStatus: "PAUSED",
    });
    mockPrisma.tenant.update.mockResolvedValue({});

    mockAuthenticateAdmin.mockResolvedValue({
      session: { shop: "unsub.myshopify.com" },
      admin: {
        graphql: vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({
            data: {
              currentAppInstallation: {
                activeSubscriptions: [],
              },
            },
          }),
        }),
      },
    });

    const request = new Request("https://app.example.com/app?shop=unsub.myshopify.com&host=abc");
    const result = await loader({ request, params: {}, context: {} } as Parameters<
      typeof loader
    >[0]);

    expect(result.planTier).toBe("PAUSED");
    expect(result.subscriptionStatus).toBe("PAUSED");
  });
});
