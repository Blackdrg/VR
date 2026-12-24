import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: {
    tenant: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
    shop: {
      updateMany: vi.fn(),
    },
    storeConnection: {
      findUnique: vi.fn(),
    },
    questionLog: {
      findMany: vi.fn(),
    },
    orderAttribution: {
      upsert: vi.fn(),
    },
    productContext: {
      upsert: vi.fn(),
      deleteMany: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
      findFirst: vi.fn(),
    },
  },
}));

vi.mock("../../db.server", () => ({
  default: mockPrisma,
}));

vi.mock("../../services/cache.server", () => ({
  invalidateProductCache: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../utils/internal-auth.server", () => ({
  verifyInternalOrCronAuth: vi.fn().mockResolvedValue(true),
}));

import { readFileSync } from "node:fs";
import path from "node:path";
vi.mock("../../services/auth.server", () => ({
  requireDashboardAuth: vi.fn(async () => ({
    tenantId: "t_shopify",
    userId: "u_1",
    role: "OWNER",
    platform: "STANDALONE",
  })),
}));

import { runBillingMaintenance } from "../../services/billing.server";
import { validateProductionEnv } from "../../utils/env.server";
import { action as billingCronAction } from "../cron.billing-maintenance";
import { action as bigCommerceWebhookAction } from "../webhooks.bigcommerce";
import { action as pricingAction } from "../pricing";

describe("Pre-Launch Roadmap Features", () => {
  const origNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.auditLog.create.mockResolvedValue({});
    mockPrisma.auditLog.findFirst.mockResolvedValue(null);
  });

  afterEach(() => {
    process.env.NODE_ENV = origNodeEnv;
  });

  it("runBillingMaintenance resets 30-day cycles, downgrades expired PAST_DUE grace, and logs overages", async () => {
    mockPrisma.tenant.findMany
      .mockResolvedValueOnce([
        {
          id: "t_over",
          paymentProvider: "STRIPE",
          externalCustomerId: null,
          monthlyQuestionsUsed: 3050,
          monthlyQuestionCap: 3000,
        },
      ])
      .mockResolvedValueOnce([{ id: "t_grace" }]);
    mockPrisma.tenant.updateMany
      .mockResolvedValueOnce({ count: 2 })
      .mockResolvedValueOnce({ count: 1 });
    mockPrisma.shop.updateMany.mockResolvedValueOnce({ count: 2 });

    const summary = await runBillingMaintenance(new Date("2026-12-11T00:00:00Z"));
    expect(summary).toEqual({
      tenantsReset: 2,
      shopsReset: 2,
      graceDowngraded: 1,
      overagesReported: 1,
    });
    expect(mockPrisma.tenant.updateMany).toHaveBeenNthCalledWith(2, {
      where: {
        id: { in: ["t_grace"] },
        subscriptionStatus: { in: ["PAST_DUE", "TRIALING"] },
      },
      data: {
        subscriptionStatus: "PAUSED",
        monthlyQuestionCap: 0,
        graceEndsAt: null,
      },
    });
    expect(mockPrisma.auditLog.create).toHaveBeenCalledTimes(2);

    const req = new Request("https://example.com/cron/billing-maintenance", {
      method: "POST",
    });
    mockPrisma.tenant.findMany.mockResolvedValue([]);
    mockPrisma.tenant.updateMany.mockResolvedValue({ count: 0 });
    mockPrisma.shop.updateMany.mockResolvedValue({ count: 0 });
    const res = await billingCronAction({ request: req, params: {}, context: {} } as never);
    expect(res.status).toBe(200);
  });

  it("BigCommerce webhook verifies secret and attributes store/order/created", async () => {
    mockPrisma.storeConnection.findUnique.mockResolvedValue({
      webhookSecret: "bc_sec_123",
      tenant: { shop: { id: "shop_bc_1" } },
    });
    mockPrisma.questionLog.findMany.mockResolvedValue([
      { shopifyProductId: "101" },
    ]);
    mockPrisma.orderAttribution.upsert.mockResolvedValue({});

    const badReq = new Request("https://example.com/webhooks/bigcommerce?storeId=abc", {
      method: "POST",
      headers: { "x-bc-webhook-secret": "wrong" },
      body: JSON.stringify({ scope: "store/order/created", data: { id: 99 } }),
    });
    const badRes = await bigCommerceWebhookAction({ request: badReq, params: {}, context: {} } as never);
    expect(badRes.status).toBe(401);

    const okReq = new Request("https://example.com/webhooks/bigcommerce?storeId=abc", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-bc-webhook-secret": "bc_sec_123",
      },
      body: JSON.stringify({
        scope: "store/order/created",
        data: {
          id: 5001,
          total_inc_tax: "129.00",
          currency_code: "USD",
          products: [{ product_id: 101 }],
        },
      }),
    });
    const okRes = await bigCommerceWebhookAction({ request: okReq, params: {}, context: {} } as never);
    expect(okRes.status).toBe(200);
    expect(mockPrisma.orderAttribution.upsert).toHaveBeenCalledTimes(1);
  });

  it("pricing.tsx enforces strict Shopify billing isolation for Shopify-only tenants", async () => {
    mockPrisma.tenant.findUnique.mockResolvedValue({
      id: "t_shopify",
      supportEmail: "owner@store.com",
      externalCustomerId: null,
      paymentProvider: null,
      shop: { shopDomain: "demo-store.myshopify.com" },
      storeConnections: [{ platform: "SHOPIFY" }],
    });

    const form = new FormData();
    form.set("intent", "checkout");
    form.set("publishableKey", "pk_live_shopify_1");
    form.set("planTier", "PRO");
    form.set("gateway", "STRIPE");

    const req = new Request("https://example.com/pricing", {
      method: "POST",
      body: form,
    });
    const res = await pricingAction({ request: req, params: {}, context: {} } as never);
    expect(res).toBeInstanceOf(Response);
    expect((res as Response).status).toBe(302);
    expect((res as Response).headers.get("Location")).toContain(
      "https://admin.shopify.com/store/demo-store/charges/",
    );

    const pricingSrc = readFileSync(
      path.resolve(process.cwd(), "app/routes/pricing.tsx"),
      "utf8",
    );
    const settingsSrc = readFileSync(
      path.resolve(process.cwd(), "app/routes/app.settings.tsx"),
      "utf8",
    );
    expect(pricingSrc).not.toContain('"FREE"');
    expect(pricingSrc).toContain('(["PRO", "GROWTH"] as const)');
    expect(settingsSrc).not.toContain('|| "FREE"');
    expect(settingsSrc).toContain("managedPricingUrl");
  });

  it("validateProductionEnv throws in production when required secrets are missing and ignores SKIP_ENV_VALIDATION on Cloud Run (K_SERVICE)", () => {
    process.env.NODE_ENV = "production";
    const prevKey = process.env.CREDENTIALS_ENCRYPTION_KEY;
    const prevSkip = process.env.SKIP_ENV_VALIDATION;
    const prevKService = process.env.K_SERVICE;
    delete process.env.CREDENTIALS_ENCRYPTION_KEY;
    process.env.SKIP_ENV_VALIDATION = "1";
    process.env.K_SERVICE = "gimik-api";
    try {
      expect(() => validateProductionEnv(true)).toThrow(
        /Missing or placeholder required production env vars/,
      );
    } finally {
      if (prevKey !== undefined) process.env.CREDENTIALS_ENCRYPTION_KEY = prevKey;
      if (prevSkip !== undefined) process.env.SKIP_ENV_VALIDATION = prevSkip;
      else delete process.env.SKIP_ENV_VALIDATION;
      if (prevKService !== undefined) process.env.K_SERVICE = prevKService;
      else delete process.env.K_SERVICE;
    }
  });
});
