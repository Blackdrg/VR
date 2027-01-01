import { afterAll, describe, expect, it, vi } from "vitest";
import prisma from "../../db.server";
import { hardDeleteTenantAccount } from "../billing.server";

describe("Phase 1: Hard Delete Live-DB Integration Test", () => {
  const createdTenantIds: string[] = [];
  const createdShopIds: string[] = [];

  afterAll(async () => {
    for (const shopId of createdShopIds) {
      await prisma.shop.deleteMany({ where: { id: shopId } }).catch(() => {});
    }
    for (const tenantId of createdTenantIds) {
      await prisma.tenant.deleteMany({ where: { id: tenantId } }).catch(() => {});
    }
  });

  it("purges tenant, shop, products, policies, questions, and cache without touching other tenants", async () => {
    const suffix = Date.now();
    const tenantA = await prisma.tenant.create({
      data: {
        name: `DeleteMe ${suffix}`,
        publishableKey: `pk_del_${suffix}`,
      },
    });
    const shopA = await prisma.shop.create({
      data: {
        shopDomain: `deleteme-${suffix}.myshopify.com`,
        tenantId: tenantA.id,
      },
    });
    await prisma.policyContext.create({
      data: {
        shopId: shopA.id,
        shippingPolicy: "Ships in 2 days",
        refundPolicy: "30-day returns",
      },
    });
    await prisma.productContext.create({
      data: {
        shopId: shopA.id,
        shopifyProductId: `gid://shopify/Product/${suffix}`,
        title: "Test Mug",
        descriptionText: "Ceramic mug",
        variantsSummary: "Default: $15 (In stock)",
      },
    });
    await prisma.questionLog.create({
      data: {
        shopId: shopA.id,
        shopifyProductId: `gid://shopify/Product/${suffix}`,
        questionText: "Is it dishwasher safe?",
        answerText: "Yes",
        wasFallback: false,
        latencyMs: 42,
      },
    });
    await prisma.faqCache.create({
      data: {
        shopId: shopA.id,
        shopifyProductId: `gid://shopify/Product/${suffix}`,
        questionHash: `hash_${suffix}`,
        originalQuestion: "Is it dishwasher safe?",
        answerText: "Yes",
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });

    const tenantB = await prisma.tenant.create({
      data: {
        name: `KeepMe ${suffix}`,
        publishableKey: `pk_keep_${suffix}`,
      },
    });
    createdTenantIds.push(tenantB.id);
    const shopB = await prisma.shop.create({
      data: {
        shopDomain: `keepme-${suffix}.myshopify.com`,
        tenantId: tenantB.id,
      },
    });
    createdShopIds.push(shopB.id);

    const res = await hardDeleteTenantAccount(tenantA.id);
    expect(res.ok).toBe(true);

    expect(await prisma.tenant.count({ where: { id: tenantA.id } })).toBe(0);
    expect(await prisma.shop.count({ where: { id: shopA.id } })).toBe(0);
    expect(await prisma.policyContext.count({ where: { shopId: shopA.id } })).toBe(0);
    expect(await prisma.productContext.count({ where: { shopId: shopA.id } })).toBe(0);
    expect(await prisma.questionLog.count({ where: { shopId: shopA.id } })).toBe(0);
    expect(await prisma.faqCache.count({ where: { shopId: shopA.id } })).toBe(0);

    // Zero cross-tenant leakage
    expect(await prisma.tenant.count({ where: { id: tenantB.id } })).toBe(1);
    expect(await prisma.shop.count({ where: { id: shopB.id } })).toBe(1);
  });

  it("aborts deletion if external subscription cancellation fails", async () => {
    const suffix = Date.now() + 1;
    process.env.STRIPE_SECRET_KEY = "sk_test_123";
    const tenant = await prisma.tenant.create({
      data: {
        name: `AbortDel ${suffix}`,
        publishableKey: `pk_abort_${suffix}`,
        paymentProvider: "STRIPE",
        externalSubscriptionId: `sub_abort_${suffix}`,
      },
    });
    createdTenantIds.push(tenant.id);
    const shop = await prisma.shop.create({
      data: {
        shopDomain: `abort-${suffix}.myshopify.com`,
        tenantId: tenant.id,
      },
    });
    createdShopIds.push(shop.id);

    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => "Stripe down",
    }) as unknown as typeof fetch;

    try {
      const res = await hardDeleteTenantAccount(tenant.id);
      expect(res.ok).toBe(false);
      expect(await prisma.tenant.count({ where: { id: tenant.id } })).toBe(1);
      expect(await prisma.shop.count({ where: { id: shop.id } })).toBe(1);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
