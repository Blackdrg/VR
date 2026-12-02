import prisma from "../db.server";

export type PlanTier = "FREE" | "PRO" | "GROWTH";

export const FREE_MONTHLY_CAP = 50;
export const PRO_MONTHLY_CAP = 100_000;
export const GROWTH_MONTHLY_CAP = 500_000;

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

export function getCapForPlan(planTier: PlanTier): number {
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
  const isProOrGrowth = tier === "PRO" || tier === "GROWTH";
  const isGrowth = tier === "GROWTH";

  return {
    canPinAnswers: isProOrGrowth,
    canCustomInstructions: isProOrGrowth,
    canMetafieldsAndPages: isGrowth,
    canMultiLanguage: isGrowth,
    canAtcAttribution: isGrowth,
    canWeeklyDigest: isGrowth,
  };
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
