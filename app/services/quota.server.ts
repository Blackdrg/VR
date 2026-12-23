import prisma from "../db.server";

export type QuotaDecision =
  | { mode: "FULL_AI"; remaining: number }
  | { mode: "CACHE_ONLY"; reason: "QUOTA_EXCEEDED" | "BILLING_HALTED" }
  | { mode: "DISABLED"; reason: "CANCELED" | "PAUSED" };

/**
 * Atomic credit reservation for non-Shopify / omnichannel tenants.
 * Prevents concurrent traffic bursts from bypassing monthlyCreditCap.
 */
export async function resolveExecutionMode(
  tenantId: string,
  costCredits: 1 | 2,
): Promise<QuotaDecision> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      id: true,
      planTier: true,
      subscriptionStatus: true,
      monthlyQuestionsUsed: true,
      monthlyQuestionCap: true,
      billingCycleStart: true,
      overageEnabled: true,
      graceEndsAt: true,
      paymentProvider: true,
    },
  });

  if (!tenant) {
    return { mode: "DISABLED", reason: "CANCELED" };
  }

  // Rolling 30-day cycle reset (optimistically locked on billingCycleStart to avoid double-reset race)
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  if (
    tenant.billingCycleStart instanceof Date &&
    Date.now() - tenant.billingCycleStart.getTime() >= thirtyDaysMs
  ) {
    if (typeof prisma.tenant.updateMany === "function") {
      await prisma.tenant.updateMany({
        where: { id: tenant.id, billingCycleStart: tenant.billingCycleStart },
        data: { monthlyQuestionsUsed: 0, billingCycleStart: new Date() },
      });
    } else {
      await prisma.tenant.update({
        where: { id: tenant.id },
        data: { monthlyQuestionsUsed: 0, billingCycleStart: new Date() },
      });
    }
  }

  if (tenant.subscriptionStatus === "CANCELED") {
    return { mode: "DISABLED", reason: "CANCELED" };
  }
  if (
    tenant.subscriptionStatus === "TRIALING" &&
    tenant.paymentProvider !== "SHOPIFY" &&
    tenant.graceEndsAt instanceof Date &&
    tenant.graceEndsAt.getTime() <= Date.now()
  ) {
    await prisma.tenant.update({
      where: { id: tenant.id },
      data: {
        subscriptionStatus: "PAUSED",
        monthlyQuestionCap: 0,
        graceEndsAt: null,
      },
    });
    return { mode: "DISABLED", reason: "PAUSED" };
  }
  if (
    tenant.subscriptionStatus === "PAUSED" ||
    tenant.planTier === "FREE" ||
    tenant.planTier === "PAUSED"
  ) {
    return { mode: "DISABLED", reason: "PAUSED" };
  }
  if (tenant.subscriptionStatus === "CACHE_ONLY") {
    return { mode: "CACHE_ONLY", reason: "BILLING_HALTED" };
  }

  // Atomic conditional UPDATE in Postgres so concurrent requests cannot race past the cap
  const updatedRows = await prisma.$executeRaw`
    UPDATE "Tenant"
    SET "monthlyQuestionsUsed" = "monthlyQuestionsUsed" + ${costCredits}
    WHERE id = ${tenantId}
      AND ("monthlyQuestionsUsed" + ${costCredits} <= "monthlyQuestionCap" OR "overageEnabled" = true)
  `;

  if (Number(updatedRows) === 0) {
    return { mode: "CACHE_ONLY", reason: "QUOTA_EXCEEDED" };
  }

  return {
    mode: "FULL_AI",
    remaining: Math.max(
      0,
      tenant.monthlyQuestionCap - (tenant.monthlyQuestionsUsed + costCredits),
    ),
  };
}

/**
 * Refunds pre-reserved credits when an AI call fails, falls back, or aborts.
 */
export async function refundExecutionCredits(
  tenantId: string,
  credits: 1 | 2,
): Promise<void> {
  if (typeof prisma.$executeRaw !== "function") return;
  await prisma.$executeRaw`
    UPDATE "Tenant"
    SET "monthlyQuestionsUsed" = GREATEST(0, "monthlyQuestionsUsed" - ${credits})
    WHERE id = ${tenantId}
  `.catch(() => {});
}
