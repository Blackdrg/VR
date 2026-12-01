import prisma from "../db.server";

export const FREE_MONTHLY_CAP = 50;
export const PRO_MONTHLY_CAP = 100_000;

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

  const isPro = shop.planTier === "PRO";
  const limitReached = !isPro && shop.monthlyQuestionsUsed >= shop.monthlyQuestionCap;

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

export async function updateShopPlanTier(
  shopId: string,
  planTier: "FREE" | "PRO",
) {
  return prisma.shop.update({
    where: { id: shopId },
    data: {
      planTier,
      monthlyQuestionCap:
        planTier === "PRO" ? PRO_MONTHLY_CAP : FREE_MONTHLY_CAP,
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
): Promise<"FREE" | "PRO"> {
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
  const hasActivePro = subs.some(
    (sub) => sub.status?.toUpperCase() === "ACTIVE",
  );
  const targetTier: "FREE" | "PRO" = hasActivePro ? "PRO" : "FREE";

  if (shop.planTier !== targetTier) {
    await updateShopPlanTier(shop.id, targetTier);
  }

  return targetTier;
}
