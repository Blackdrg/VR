import prisma from "../db.server";

export type PlanTier = "FREE" | "PRO" | "GROWTH";
export type BillingPlanTier = PlanTier | "ENTERPRISE";

export const FREE_MONTHLY_CAP = 50;
export const PRO_MONTHLY_CAP = 3_000;
export const GROWTH_MONTHLY_CAP = 8_000;
export const ENTERPRISE_MONTHLY_CAP = 25_000;

export const SAAS_PLAN_DETAILS = {
  FREE: {
    name: "Free",
    priceLabel: "$0 / month",
    monthlyCap: FREE_MONTHLY_CAP,
    features: [
      "50 AI Credits / month",
      "Unlimited cached FAQ hits ($0 cost)",
      "Theme App Extension & Shadow DOM SDK",
      "Product & policy auto-sync",
    ],
  },
  PRO: {
    name: "Pro",
    priceLabel: "$29 / month (7-day free trial)",
    monthlyCap: PRO_MONTHLY_CAP,
    features: [
      "3,000 AI Credits / month + Unlimited cached hits",
      "Custom tone & store instructions",
      "Manual answer pinning & Q&A override",
      "Priority support & full analytics",
    ],
  },
  GROWTH: {
    name: "Growth",
    priceLabel: "$49 / month (7-day free trial)",
    monthlyCap: GROWTH_MONTHLY_CAP,
    features: [
      "8,000 AI Credits / month + Unlimited cached hits",
      "Product metafields & store pages AI sync",
      "Auto-translated multi-language replies",
      "Add-to-Cart conversion attribution & weekly digest",
    ],
  },
  ENTERPRISE: {
    name: "Enterprise",
    priceLabel: "$149 / month",
    monthlyCap: ENTERPRISE_MONTHLY_CAP,
    features: [
      "25,000 AI Credits / month + Unlimited cached hits",
      "Omnichannel WhatsApp + MCP Agent APIs",
      "Dedicated rate-limit & SLA support",
      "Stripe & Razorpay invoicing",
    ],
  },
} as const;

export const PLAN_DETAILS = {
  FREE: {
    name: "Free",
    priceLabel: "$0 / month",
    monthlyCap: FREE_MONTHLY_CAP,
    features: [
      "50 AI-answered shopper questions / month",
      "Unlimited cached FAQ hits ($0 cost)",
      "Theme App Extension widget",
      "Product & policy auto-sync",
    ],
  },
  PRO: {
    name: "Pro",
    priceLabel: "$29 / month (7-day free trial)",
    monthlyCap: PRO_MONTHLY_CAP,
    features: [
      "Unlimited AI-answered shopper questions",
      "Custom tone & store instructions",
      "Manual answer pinning & Q&A override",
      "Priority support & full analytics",
    ],
  },
  GROWTH: {
    name: "Growth",
    priceLabel: "$49 / month (7-day free trial)",
    monthlyCap: GROWTH_MONTHLY_CAP,
    features: [
      "Everything in Pro",
      "Product metafields & store pages AI sync",
      "Auto-translated multi-language replies",
      "Add-to-Cart conversion attribution & weekly digest",
    ],
  },
} as const;

export async function ensureShopRecord(shopDomain: string) {
  const existing = await prisma.shop.findUnique({
    where: { shopDomain },
    include: { widgetConfig: true, policyContext: true },
  });

  if (existing) {
    return existing;
  }

  return prisma.shop.create({
    data: {
      shopDomain,
      planTier: "FREE",
      monthlyQuestionCap: FREE_MONTHLY_CAP,
      widgetConfig: {
        create: {},
      },
    },
    include: { widgetConfig: true, policyContext: true },
  });
}

export async function resetBillingCycleIfNeeded(shopId: string) {
  const shop = await prisma.shop.findUnique({
    where: { id: shopId },
    include: { widgetConfig: true, policyContext: true },
  });
  if (!shop) return null;

  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  if (Date.now() - shop.billingCycleStart.getTime() >= thirtyDaysMs) {
    return prisma.shop.update({
      where: { id: shop.id },
      data: {
        monthlyQuestionsUsed: 0,
        billingCycleStart: new Date(),
      },
      include: { widgetConfig: true, policyContext: true },
    });
  }

  return shop;
}

export async function checkShopQuota(shopDomain: string) {
  const ensured = await ensureShopRecord(shopDomain);
  const shop = (await resetBillingCycleIfNeeded(ensured.id)) ?? ensured;

  const isPaid = shop.planTier === "PRO" || shop.planTier === "GROWTH";
  const limitReached = !isPaid && shop.monthlyQuestionsUsed >= shop.monthlyQuestionCap;

  return {
    allowed: !limitReached,
    limitReached,
    shop,
    fallbackEmail: shop.supportEmail || `support@${shopDomain}`,
  };
}

export async function incrementShopUsage(shopId: string) {
  return prisma.shop.update({
    where: { id: shopId },
    data: {
      monthlyQuestionsUsed: { increment: 1 },
    },
  });
}

export function getCapForPlan(planTier: BillingPlanTier): number {
  if (planTier === "ENTERPRISE") return ENTERPRISE_MONTHLY_CAP;
  if (planTier === "GROWTH") return GROWTH_MONTHLY_CAP;
  if (planTier === "PRO") return PRO_MONTHLY_CAP;
  return FREE_MONTHLY_CAP;
}

export interface PlanEntitlements {
  canPinAnswers: boolean;
  canCustomInstructions: boolean;
  canMetafieldsAndPages: boolean;
  canMultiLanguage: boolean;
  canAtcAttribution: boolean;
  canWeeklyDigest: boolean;
}

export function getPlanEntitlements(planTier: string | null | undefined): PlanEntitlements {
  const tier = (planTier || "FREE").toUpperCase();
  const isProOrAbove =
    tier === "PRO" || tier === "GROWTH" || tier === "ENTERPRISE";
  const isGrowthOrAbove = tier === "GROWTH" || tier === "ENTERPRISE";

  return {
    canPinAnswers: isProOrAbove,
    canCustomInstructions: isProOrAbove,
    canMetafieldsAndPages: isGrowthOrAbove,
    canMultiLanguage: isGrowthOrAbove,
    canAtcAttribution: isGrowthOrAbove,
    canWeeklyDigest: isGrowthOrAbove,
  };
}

export async function checkTenantQuota(tenantId: string) {
  let tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
  if (!tenant) {
    return { allowed: false, limitReached: true, tenant: null };
  }

  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  if (Date.now() - tenant.billingCycleStart.getTime() >= thirtyDaysMs) {
    tenant = await prisma.tenant.update({
      where: { id: tenant.id },
      data: { monthlyQuestionsUsed: 0, billingCycleStart: new Date() },
    });
  }

  const isPaid =
    tenant.planTier === "PRO" ||
    tenant.planTier === "GROWTH" ||
    tenant.planTier === "ENTERPRISE";
  const isActive = tenant.subscriptionStatus !== "CANCELED";
  const limitReached =
    (!isPaid || !isActive) &&
    tenant.monthlyQuestionsUsed >= tenant.monthlyQuestionCap;

  return {
    allowed: !limitReached,
    limitReached,
    tenant,
  };
}

export async function incrementTenantUsage(tenantId: string, credits = 1) {
  return prisma.tenant.update({
    where: { id: tenantId },
    data: { monthlyQuestionsUsed: { increment: credits } },
  });
}

/**
 * Records daily token & AI credit usage for unit-economics monitoring.
 */
export async function recordTenantUsageDaily(params: {
  tenantId: string;
  inputTokens?: number | null;
  outputTokens?: number | null;
  embeddingTokens?: number | null;
  aiCredits?: number;
}) {
  const input = Math.max(0, params.inputTokens ?? 0);
  const output = Math.max(0, params.outputTokens ?? 0);
  const embedding = Math.max(0, params.embeddingTokens ?? 0);
  const credits = Math.max(0, params.aiCredits ?? 1);
  const estimatedCostUsd =
    (input * 0.1 + output * 0.4 + embedding * 0.02) / 1_000_000;
  const day = new Date().toISOString().slice(0, 10);

  return prisma.tenantUsageDaily.upsert({
    where: { tenantId_day: { tenantId: params.tenantId, day } },
    update: {
      inputTokens: { increment: input },
      outputTokens: { increment: output },
      embeddingTokens: { increment: embedding },
      aiCreditsUsed: { increment: credits },
      estimatedCostUsd: { increment: estimatedCostUsd },
    },
    create: {
      tenantId: params.tenantId,
      day,
      inputTokens: input,
      outputTokens: output,
      embeddingTokens: embedding,
      aiCreditsUsed: credits,
      estimatedCostUsd,
    },
  });
}

export async function updateTenantSubscription(params: {
  tenantId: string;
  planTier: BillingPlanTier;
  paymentProvider?: "STRIPE" | "RAZORPAY" | "SHOPIFY";
  externalCustomerId?: string | null;
  externalSubscriptionId?: string | null;
  subscriptionStatus?:
    | "TRIALING"
    | "ACTIVE"
    | "PAST_DUE"
    | "CACHE_ONLY"
    | "CANCELED";
  graceEndsAt?: Date | null;
  resetCycleUsage?: boolean;
}) {
  const cap = getCapForPlan(params.planTier);
  const tenant = await prisma.tenant.update({
    where: { id: params.tenantId },
    data: {
      planTier: params.planTier,
      monthlyQuestionCap: cap,
      ...(params.resetCycleUsage
        ? { monthlyQuestionsUsed: 0, billingCycleStart: new Date() }
        : {}),
      ...(params.paymentProvider !== undefined
        ? { paymentProvider: params.paymentProvider }
        : {}),
      ...(params.externalCustomerId !== undefined
        ? { externalCustomerId: params.externalCustomerId }
        : {}),
      ...(params.externalSubscriptionId !== undefined
        ? { externalSubscriptionId: params.externalSubscriptionId }
        : {}),
      ...(params.subscriptionStatus !== undefined
        ? { subscriptionStatus: params.subscriptionStatus }
        : {}),
      ...(params.graceEndsAt !== undefined
        ? { graceEndsAt: params.graceEndsAt }
        : {}),
    },
    include: { shop: { select: { id: true } } },
  });

  if (tenant.shop && params.planTier !== "ENTERPRISE") {
    await prisma.shop.update({
      where: { id: tenant.shop.id },
      data: { planTier: params.planTier, monthlyQuestionCap: cap },
    });
  }

  return tenant;
}

/**
 * Cancels any active Stripe or Razorpay subscription when a store uninstalls.
 */
export async function cancelExternalSubscriptionIfAny(tenantId: string) {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { paymentProvider: true, externalSubscriptionId: true },
  });
  if (!tenant?.externalSubscriptionId) return { canceled: false };

  if (
    tenant.paymentProvider === "STRIPE" &&
    process.env.STRIPE_SECRET_KEY
  ) {
    await fetch(
      `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(tenant.externalSubscriptionId)}`,
      {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
        },
      },
    ).catch(() => {});
    return { canceled: true, provider: "STRIPE" as const };
  }

  if (
    tenant.paymentProvider === "RAZORPAY" &&
    process.env.RAZORPAY_KEY_ID &&
    process.env.RAZORPAY_KEY_SECRET
  ) {
    const auth = Buffer.from(
      `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`,
    ).toString("base64");
    await fetch(
      `https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(tenant.externalSubscriptionId)}/cancel`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ cancel_at_cycle_end: 0 }),
      },
    ).catch(() => {});
    return { canceled: true, provider: "RAZORPAY" as const };
  }

  return { canceled: false };
}

export function resolvePlanFromName(name?: string | null): PlanTier {
  const normalized = (name || "").toLowerCase();
  if (normalized.includes("growth")) return "GROWTH";
  if (normalized.includes("pro")) return "PRO";
  return "PRO";
}

export async function updateShopPlanTier(
  shopId: string,
  planTier: PlanTier,
) {
  return prisma.shop.update({
    where: { id: shopId },
    data: {
      planTier,
      monthlyQuestionCap: getCapForPlan(planTier),
    },
  });
}

export function getManagedPricingUrl(shopDomain: string): string {
  const storeHandle = shopDomain.replace(/\.myshopify\.com$/i, "");
  const appHandle = process.env.SHOPIFY_APP_HANDLE || "faq-objection-buster";
  return `https://admin.shopify.com/store/${storeHandle}/charges/${appHandle}/pricing_plans`;
}

interface AdminGraphqlClient {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
}

const ACTIVE_SUBSCRIPTIONS_QUERY = `#graphql
  query ActiveAppSubscriptions {
    currentAppInstallation {
      activeSubscriptions {
        id
        name
        status
      }
    }
  }
`;

/**
 * Queries Shopify Managed Pricing activeSubscriptions via Admin GraphQL and
 * keeps Shop.planTier + monthlyQuestionCap in sync.
 */
export async function syncShopSubscription(
  admin: AdminGraphqlClient,
  shopDomain: string,
): Promise<PlanTier> {
  const shop = await ensureShopRecord(shopDomain);
  const res = await admin.graphql(ACTIVE_SUBSCRIPTIONS_QUERY);
  const json = (await res.json()) as {
    data?: {
      currentAppInstallation?: {
        activeSubscriptions?: Array<{
          id: string;
          name: string;
          status: string;
        }>;
      };
    };
  };

  const subs = json.data?.currentAppInstallation?.activeSubscriptions ?? [];
  const activeSub = subs.find(
    (sub) => sub.status?.toUpperCase() === "ACTIVE",
  );
  const targetTier: PlanTier = activeSub
    ? resolvePlanFromName(activeSub.name)
    : "FREE";

  if (shop.planTier !== targetTier) {
    await updateShopPlanTier(shop.id, targetTier);
  }

  return targetTier;
}
