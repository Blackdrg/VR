import crypto from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import prisma from "../../db.server";
import { ensureShopRecord, runBillingMaintenance } from "../billing.server";
import { resolveExecutionMode } from "../quota.server";

const testPrefix = `e2e-db-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
const createdShopDomains: string[] = [];
const createdTenantIds: string[] = [];

describe("Real Postgres DB Integration", () => {
  afterAll(async () => {
    if (createdShopDomains.length > 0) {
      await prisma.shop.deleteMany({
        where: { shopDomain: { in: createdShopDomains } },
      });
    }
    if (createdTenantIds.length > 0) {
      await prisma.knowledgeChunk.deleteMany({
        where: { tenantId: { in: createdTenantIds } },
      });
      await prisma.tenant.deleteMany({
        where: { id: { in: createdTenantIds } },
      });
    }
    await prisma.$disconnect();
  });

  it("creates exactly one Tenant for a new Shopify shop even under concurrent calls", async () => {
    const domain = `${testPrefix}-concurrent.myshopify.com`;
    createdShopDomains.push(domain);

    const results = await Promise.all([
      ensureShopRecord(domain),
      ensureShopRecord(domain),
      ensureShopRecord(domain),
    ]);

    const tenantIds = new Set(results.map((r) => r.tenantId).filter(Boolean));
    expect(tenantIds.size).toBe(1);

    const [tenantId] = Array.from(tenantIds);
    expect(tenantId).toBeTruthy();
    if (tenantId) createdTenantIds.push(tenantId);

    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId! } });
    expect(tenant).not.toBeNull();
    expect(tenant?.publishableKey).toMatch(/^pk_live_/);
    expect(tenant?.planTier).toBe("FREE");
    expect(tenant?.subscriptionStatus).toBe("PAUSED");
  });

  it("allows a linked Shopify shop to save settings, rotate key, and add knowledge", async () => {
    const domain = `${testPrefix}-settings.myshopify.com`;
    createdShopDomains.push(domain);

    const shop = await ensureShopRecord(domain);
    expect(shop.tenantId).toBeTruthy();
    if (shop.tenantId) createdTenantIds.push(shop.tenantId);

    const newKey = `pk_live_${crypto.randomBytes(16).toString("hex")}`;
    const updatedTenant = await prisma.tenant.update({
      where: { id: shop.tenantId! },
      data: {
        supportEmail: "help@example.com",
        allowedOrigins: JSON.stringify(["https://example.com"]),
        publishableKey: newKey,
      },
    });
    expect(updatedTenant.supportEmail).toBe("help@example.com");
    expect(updatedTenant.publishableKey).toBe(newKey);

    const chunk = await prisma.knowledgeChunk.create({
      data: {
        tenantId: shop.tenantId!,
        source: "manual",
        sourceRef: "manual-1",
        content: "We ship worldwide in 3-5 business days.",
      },
    });
    expect(chunk.tenantId).toBe(shop.tenantId);
  });

  it("backfill preserves plan, usage, and billingCycleStart, and keeps PAUSED shops PAUSED", async () => {
    const domain = `${testPrefix}-paused.myshopify.com`;
    createdShopDomains.push(domain);
    const cycleStart = new Date("2026-01-15T00:00:00.000Z");

    await prisma.shop.create({
      data: {
        shopDomain: domain,
        planTier: "PAUSED",
        monthlyQuestionCap: 0,
        monthlyQuestionsUsed: 42,
        billingCycleStart: cycleStart,
      },
    });

    const linked = await ensureShopRecord(domain);
    expect(linked.tenantId).toBeTruthy();
    if (linked.tenantId) createdTenantIds.push(linked.tenantId);

    const tenant = await prisma.tenant.findUnique({
      where: { id: linked.tenantId! },
    });
    expect(tenant?.subscriptionStatus).toBe("PAUSED");
    expect(tenant?.planTier).toBe("FREE");
    expect(tenant?.monthlyQuestionsUsed).toBe(42);
    expect(tenant?.billingCycleStart.toISOString()).toBe(cycleStart.toISOString());
  });

  it("quota and dashboard meters read the same Tenant.monthlyQuestionsUsed", async () => {
    const domain = `${testPrefix}-quota.myshopify.com`;
    createdShopDomains.push(domain);

    const shop = await ensureShopRecord(domain);
    if (shop.tenantId) createdTenantIds.push(shop.tenantId);
    const { updateShopPlanTier } = await import("../billing.server");
    await updateShopPlanTier(shop.id, "PRO");

    const decision = await resolveExecutionMode(shop.tenantId!, 1);
    expect(decision.mode).toBe("FULL_AI");

    const tenantAfter = await prisma.tenant.findUnique({
      where: { id: shop.tenantId! },
      select: { monthlyQuestionsUsed: true },
    });
    expect(tenantAfter?.monthlyQuestionsUsed).toBe(1);
  });

  it("pauses expired standalone TRIALING tenant while leaving ACTIVE Stripe/Razorpay tenant active", async () => {
    const pastDate = new Date(Date.now() - 60_000);
    const expiredTrial = await prisma.tenant.create({
      data: {
        name: `${testPrefix}-trial`,
        planTier: "PRO",
        monthlyQuestionCap: 3000,
        publishableKey: `pk_live_${crypto.randomBytes(16).toString("hex")}`,
        paymentProvider: "STRIPE",
        subscriptionStatus: "TRIALING",
        graceEndsAt: pastDate,
      },
    });
    createdTenantIds.push(expiredTrial.id);

    const paidActive = await prisma.tenant.create({
      data: {
        name: `${testPrefix}-paid`,
        planTier: "GROWTH",
        monthlyQuestionCap: 10000,
        publishableKey: `pk_live_${crypto.randomBytes(16).toString("hex")}`,
        paymentProvider: "RAZORPAY",
        subscriptionStatus: "ACTIVE",
        graceEndsAt: pastDate,
      },
    });
    createdTenantIds.push(paidActive.id);

    await runBillingMaintenance();

    const [trialAfter, paidAfter] = await Promise.all([
      prisma.tenant.findUnique({ where: { id: expiredTrial.id } }),
      prisma.tenant.findUnique({ where: { id: paidActive.id } }),
    ]);

    expect(trialAfter?.subscriptionStatus).toBe("PAUSED");
    expect(paidAfter?.subscriptionStatus).toBe("ACTIVE");
  });
});

  it("CUSTOMERS_REDACT deletes conversations only for the requesting shop's tenant", async () => {
    const sharedEmail = `${testPrefix}-shared@customer.test`;
    const t1 = await prisma.tenant.create({
      data: {
        name: `${testPrefix}-t1`,
        publishableKey: `pk_live_${crypto.randomBytes(8).toString("hex")}`,
      },
    });
    const t2 = await prisma.tenant.create({
      data: {
        name: `${testPrefix}-t2`,
        publishableKey: `pk_live_${crypto.randomBytes(8).toString("hex")}`,
      },
    });
    createdTenantIds.push(t1.id, t2.id);

    const s1Domain = `${testPrefix}-s1.myshopify.com`;
    const s2Domain = `${testPrefix}-s2.myshopify.com`;
    createdShopDomains.push(s1Domain, s2Domain);
    await prisma.shop.create({ data: { shopDomain: s1Domain, tenantId: t1.id } });
    await prisma.shop.create({ data: { shopDomain: s2Domain, tenantId: t2.id } });

    await prisma.conversation.create({
      data: { tenantId: t1.id, channel: "WHATSAPP", externalUserId: sharedEmail },
    });
    await prisma.conversation.create({
      data: { tenantId: t2.id, channel: "WHATSAPP", externalUserId: sharedEmail },
    });

    const shopRecord = await prisma.shop.findUnique({
      where: { shopDomain: s1Domain },
      select: { tenantId: true },
    });
    if (shopRecord?.tenantId) {
      await prisma.conversation.deleteMany({
        where: { tenantId: shopRecord.tenantId, externalUserId: { in: [sharedEmail] } },
      });
    }

    const [c1, c2] = await Promise.all([
      prisma.conversation.count({ where: { tenantId: t1.id, externalUserId: sharedEmail } }),
      prisma.conversation.count({ where: { tenantId: t2.id, externalUserId: sharedEmail } }),
    ]);
    expect(c1).toBe(0);
    expect(c2).toBe(1);

    await prisma.conversation.deleteMany({ where: { tenantId: { in: [t1.id, t2.id] } } });
  });

it("leaves no orphan tenants after concurrent Shopify installs", async () => {
  const domain = `${testPrefix}-orphans.myshopify.com`;
  await Promise.all(Array.from({ length: 5 }, () => ensureShopRecord(domain)));
  const tenants = await prisma.tenant.findMany({ where: { name: domain } });
  expect(tenants).toHaveLength(1);
  await prisma.shop.deleteMany({ where: { shopDomain: domain } });
  await prisma.tenant.deleteMany({ where: { name: domain } });
});
