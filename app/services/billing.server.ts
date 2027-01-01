import crypto from "node:crypto";
import prisma from "../db.server";

export type PlanTier = "PRO" | "GROWTH";
export type BillingPlanTier = PlanTier | "ENTERPRISE";

export const PRO_MONTHLY_CAP = 3_000;
export const GROWTH_MONTHLY_CAP = 8_000;
export const ENTERPRISE_MONTHLY_CAP = 25_000;

export const SAAS_PLAN_DETAILS = {
  PRO: {
    name: "Pro",
    priceLabel: "$29 / month (14-day free trial)",
    monthlyCap: PRO_MONTHLY_CAP,
    features: [
      "3,000 AI Credits / month + Unlimited cached hits",
      "PDP FAQ widget (Theme Extension + Universal Shadow DOM SDK)",
      "L1/L2 semantic caching",
      "PDF / Size Chart / Judge.me / Loox ingestion",
      "Q&A Inbox & manual FAQ pinning",
    ],
  },
  GROWTH: {
    name: "Growth",
    priceLabel: "$49 / month (14-day free trial)",
    monthlyCap: GROWTH_MONTHLY_CAP,
    features: [
      "8,000 AI Credits / month + Unlimited cached hits",
      "Everything in Pro + 24h ATC & GMV attribution",
      "Multi-Turn Shopping Agent & WhatsApp Cloud API",
      "Helpdesk Handoff (Gorgias, Zendesk, Freshdesk)",
      "Objection Intelligence, 1-click PDP patch, UCP/MCP & CSV/JSON exports",
    ],
  },
} as const;

export const PLAN_DETAILS = {
  PRO: {
    name: "Pro",
    priceLabel: "$29 / month (14-day free trial)",
    monthlyCap: PRO_MONTHLY_CAP,
    features: SAAS_PLAN_DETAILS.PRO.features,
  },
  GROWTH: {
    name: "Growth",
    priceLabel: "$49 / month (14-day free trial)",
    monthlyCap: GROWTH_MONTHLY_CAP,
    features: SAAS_PLAN_DETAILS.GROWTH.features,
  },
} as const;

export function isPaidPlanTier(planTier: string | null | undefined): boolean {
  const tier = (planTier || "").toUpperCase();
  return tier === "PRO" || tier === "GROWTH" || tier === "ENTERPRISE";
}

export function isGrowthOrAbove(planTier: string | null | undefined): boolean {
  const tier = (planTier || "").toUpperCase();
  return tier === "GROWTH" || tier === "ENTERPRISE";
}

export function isSubscriptionActiveOrTrialing(
  status: string | null | undefined,
): boolean {
  const normalized = (status || "").toUpperCase();
  return normalized === "ACTIVE" || normalized === "TRIALING";
}

function isStandaloneSyntheticDomain(shopDomain: string): boolean {
  return shopDomain.startsWith("standalone-") && shopDomain.endsWith(".local");
}

function generatePublishableKey(): string {
  return `pk_live_${crypto.randomBytes(16).toString("hex")}`;
}

export async function ensureShopRecord(shopDomain: string) {
  const existing = await prisma.shop.findUnique({
    where: { shopDomain },
    include: { widgetConfig: true, policyContext: true },
  });
  if (existing) {
    if (!existing.tenantId && !isStandaloneSyntheticDomain(shopDomain)) {
      const tenant = await prisma.tenant.create({
        data: {
          name: shopDomain,
          planTier: existing.planTier === "PAUSED" ? "FREE" : existing.planTier,
          monthlyQuestionCap: existing.monthlyQuestionCap,
          monthlyQuestionsUsed: existing.monthlyQuestionsUsed,
          billingCycleStart: existing.billingCycleStart,
          supportEmail: existing.supportEmail,
          publishableKey: generatePublishableKey(),
          paymentProvider: "SHOPIFY",
          subscriptionStatus: existing.planTier === "PAUSED" ? "PAUSED" : "ACTIVE",
        },
      });
      return prisma.shop.update({
        where: { id: existing.id },
        data: { tenantId: tenant.id },
        include: { widgetConfig: true, policyContext: true },
      });
    }
    return existing;
  }

  try {
    const isStandalone = isStandaloneSyntheticDomain(shopDomain);
    return await prisma.shop.create({
      data: {
        shopDomain,
        ...(isStandalone
          ? {}
          : {
              tenant: {
                create: {
                  name: shopDomain,
                  planTier: "FREE",
                  monthlyQuestionCap: 0,
                  publishableKey: generatePublishableKey(),
                  paymentProvider: "SHOPIFY",
                  subscriptionStatus: "PAUSED",
                },
              },
            }),
        planTier: isStandalone ? "PRO" : "PAUSED",
        monthlyQuestionCap: isStandalone ? PRO_MONTHLY_CAP : 0,
        widgetConfig: {
          create: {},
        },
      },
      include: { widgetConfig: true, policyContext: true },
    });
  } catch (err: unknown) {
    if ((err as { code?: string })?.code === "P2002") {
      const raced = await prisma.shop.findUnique({
        where: { shopDomain },
        include: { widgetConfig: true, policyContext: true },
      });
      if (raced) return raced;
    }
    throw err;
  }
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

  const isPaid = isPaidPlanTier(shop.planTier);
  const limitReached = !isPaid || shop.monthlyQuestionsUsed >= shop.monthlyQuestionCap;

  return {
    allowed: !limitReached,
    limitReached,
    shop,
    fallbackEmail: shop.supportEmail || "",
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

export function getCapForPlan(planTier: string): number {
  const tier = (planTier || "").toUpperCase();
  if (tier === "ENTERPRISE") return ENTERPRISE_MONTHLY_CAP;
  if (tier === "GROWTH") return GROWTH_MONTHLY_CAP;
  if (tier === "PRO") return PRO_MONTHLY_CAP;
  return 0;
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
  const tier = (planTier || "").toUpperCase();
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

  const isPaid = isPaidPlanTier(tenant.planTier);
  const isActive = isSubscriptionActiveOrTrialing(tenant.subscriptionStatus);
  const effectiveCap = isPaid && isActive ? tenant.monthlyQuestionCap : 0;
  const limitReached =
    !isPaid || !isActive || tenant.monthlyQuestionsUsed >= effectiveCap;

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
  planTier: BillingPlanTier | "PAUSED";
  paymentProvider?: "STRIPE" | "RAZORPAY" | "SHOPIFY";
  externalCustomerId?: string | null;
  externalSubscriptionId?: string | null;
  subscriptionStatus?:
    | "TRIALING"
    | "ACTIVE"
    | "PAST_DUE"
    | "CACHE_ONLY"
    | "PAUSED"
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

async function cancelWithRetry(
  doFetch: () => Promise<Response>,
  maxAttempts = 2,
): Promise<{ ok: boolean; status?: number; error?: string }> {
  let lastError = "Unknown error";
  let lastStatus: number | undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await doFetch();
      lastStatus = res.status;
      if (res.ok) {
        return { ok: true, status: res.status };
      }
      const body = await res.text().catch(() => "");
      lastError = `HTTP ${res.status}: ${body.slice(0, 200)}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  return { ok: false, status: lastStatus, error: lastError };
}

/**
 * Cancels any active Stripe or Razorpay subscription when a store uninstalls or deletes account.
 */
export async function cancelExternalSubscriptionIfAny(tenantId: string): Promise<{
  canceled: boolean;
  hadSubscription?: boolean;
  provider?: "STRIPE" | "RAZORPAY";
  error?: string;
}> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { paymentProvider: true, externalSubscriptionId: true },
  });
  if (!tenant?.externalSubscriptionId) {
    return { canceled: false, hadSubscription: false };
  }
  const subId = tenant.externalSubscriptionId;

  if (
    tenant.paymentProvider === "STRIPE" &&
    process.env.STRIPE_SECRET_KEY
  ) {
    const res = await cancelWithRetry(() =>
      fetch(
        `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(subId)}`,
        {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
          },
        },
      ),
    );
    if (!res.ok) {
      console.error(
        `[billing] CRITICAL: Stripe subscription cancellation failed for tenant=${tenantId} sub=${tenant.externalSubscriptionId}: ${res.error}`,
      );
      return {
        canceled: false,
        hadSubscription: true,
        provider: "STRIPE" as const,
        error: res.error,
      };
    }
    return { canceled: true, hadSubscription: true, provider: "STRIPE" as const };
  }

  if (
    tenant.paymentProvider === "RAZORPAY" &&
    process.env.RAZORPAY_KEY_ID &&
    process.env.RAZORPAY_KEY_SECRET
  ) {
    const auth = Buffer.from(
      `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`,
    ).toString("base64");
    const res = await cancelWithRetry(() =>
      fetch(
        `https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(subId)}/cancel`,
        {
          method: "POST",
          headers: {
            Authorization: `Basic ${auth}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ cancel_at_cycle_end: 0 }),
        },
      ),
    );
    if (!res.ok) {
      console.error(
        `[billing] CRITICAL: Razorpay subscription cancellation failed for tenant=${tenantId} sub=${tenant.externalSubscriptionId}: ${res.error}`,
      );
      return {
        canceled: false,
        hadSubscription: true,
        provider: "RAZORPAY" as const,
        error: res.error,
      };
    }
    return { canceled: true, hadSubscription: true, provider: "RAZORPAY" as const };
  }

  return { canceled: false, hadSubscription: true, error: "Payment provider credentials not configured" };
}

/**
 * Hard-deletes a tenant account: cancels any active external subscription first,
 * deletes all associated shops (cascading products, questions, cache, policies),
 * and then deletes the tenant record.
 */
export async function hardDeleteTenantAccount(tenantId: string): Promise<{
  ok: boolean;
  message?: string;
}> {
  const cancelResult = await cancelExternalSubscriptionIfAny(tenantId);
  if (cancelResult.hadSubscription && !cancelResult.canceled) {
    return {
      ok: false,
      message: `Failed to cancel active subscription (${cancelResult.error ?? "unknown error"}). Account was not deleted.`,
    };
  }

  await prisma.shop.deleteMany({ where: { tenantId } });
  await prisma.tenant.delete({ where: { id: tenantId } });
  return { ok: true };
}

export function resolvePlanFromName(name?: string | null): PlanTier | null {
  const normalized = (name || "").toLowerCase();
  if (normalized.includes("enterprise")) return "ENTERPRISE" as PlanTier;
  if (normalized.includes("growth")) return "GROWTH";
  if (normalized.includes("pro")) return "PRO";
  console.error("ALERT: Unknown subscription plan name", { name });
  return null;
}

export async function updateShopPlanTier(
  shopId: string,
  planTier: PlanTier | "PAUSED",
) {
  const cap = getCapForPlan(planTier);
  const updated = await prisma.shop.update({
    where: { id: shopId },
    data: {
      planTier,
      monthlyQuestionCap: cap,
    },
  });

  if (updated.tenantId) {
    await prisma.tenant.update({
      where: { id: updated.tenantId },
      data: {
        planTier: planTier === "PAUSED" ? "FREE" : planTier,
        monthlyQuestionCap: cap,
        subscriptionStatus: planTier === "PAUSED" ? "PAUSED" : "ACTIVE",
      },
    });
  }

  return updated;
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
): Promise<PlanTier | "PAUSED"> {
  const shop = await ensureShopRecord(shopDomain);
  const res = await admin.graphql(ACTIVE_SUBSCRIPTIONS_QUERY);
  if (!res.ok) {
    return (shop.planTier as PlanTier | "PAUSED") || "PAUSED";
  }
  const json = (await res.json()) as {
    errors?: Array<{ message?: string }>;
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
  if (
    json.errors?.length ||
    !json.data?.currentAppInstallation ||
    !Array.isArray(json.data.currentAppInstallation.activeSubscriptions)
  ) {
    return (shop.planTier as PlanTier | "PAUSED") || "PAUSED";
  }

  const subs = json.data.currentAppInstallation.activeSubscriptions;
  const activeSub = subs.find((sub) => {
    const s = sub.status?.toUpperCase();
    return s === "ACTIVE" || s === "TRIALING";
  });
  const resolved = activeSub ? resolvePlanFromName(activeSub.name) : null;
  const targetTier: PlanTier | "PAUSED" = activeSub
    ? resolved ?? "PRO"
    : "PAUSED";

  await updateShopPlanTier(shop.id, targetTier);

  return targetTier;
}

export interface BillingMaintenanceSummary {
  tenantsReset: number;
  shopsReset: number;
  graceDowngraded: number;
  overagesReported: number;
}

/**
 * Daily billing maintenance:
 * 1) Reports metered overages for overageEnabled tenants rolling over a 30-day cycle.
 * 2) Resets monthlyQuestionsUsed to 0 for Tenants & Shops past their 30-day cycle.
 * 3) Downgrades PAST_DUE tenants whose graceEndsAt window has expired to CACHE_ONLY.
 */
export async function runBillingMaintenance(
  now = new Date(),
): Promise<BillingMaintenanceSummary> {
  const cycleCutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const dayKey = now.toISOString().slice(0, 10);
  let overagesReported = 0;

  // 1. Report metered overage for rolled-over tenants before resetting usage (idempotent per tenant/day)
  const overageTenants = await prisma.tenant.findMany({
    where: {
      overageEnabled: true,
      billingCycleStart: { lte: cycleCutoff },
    },
    select: {
      id: true,
      paymentProvider: true,
      externalCustomerId: true,
      monthlyQuestionsUsed: true,
      monthlyQuestionCap: true,
    },
  });

  for (const t of overageTenants) {
    const overageUnits = Math.max(0, t.monthlyQuestionsUsed - t.monthlyQuestionCap);
    if (overageUnits <= 0) continue;

    const idempotencyResource = `${t.id}:${dayKey}`;
    if (typeof prisma.auditLog?.findFirst === "function") {
      const alreadyReported = await prisma.auditLog.findFirst({
        where: {
          tenantId: t.id,
          action: "OVERAGE_REPORTED",
          resource: idempotencyResource,
        },
        select: { id: true },
      });
      if (alreadyReported) continue;
    }

    if (
      t.paymentProvider === "STRIPE" &&
      t.externalCustomerId &&
      process.env.STRIPE_SECRET_KEY &&
      process.env.STRIPE_OVERAGE_METER_EVENT
    ) {
      const params = new URLSearchParams({
        event_name: process.env.STRIPE_OVERAGE_METER_EVENT,
        "payload[stripe_customer_id]": t.externalCustomerId,
        "payload[value]": String(overageUnits),
        identifier: `overage_${t.id}_${dayKey}`,
      });
      await fetch("https://api.stripe.com/v1/billing/meter_events", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: params.toString(),
      }).catch(() => {});
    }

    await prisma.auditLog
      .create({
        data: {
          tenantId: t.id,
          actor: "cron:billing-maintenance",
          action: "OVERAGE_REPORTED",
          resource: idempotencyResource,
          metadataJson: JSON.stringify({
            overageUnits,
            dayKey,
            paymentProvider: t.paymentProvider,
          }),
        },
      })
      .catch(() => {});
    overagesReported += 1;
  }

  // 2. Reset 30-day rolling billing cycles
  const [tenantReset, shopReset] = await Promise.all([
    prisma.tenant.updateMany({
      where: { billingCycleStart: { lte: cycleCutoff } },
      data: { monthlyQuestionsUsed: 0, billingCycleStart: now },
    }),
    prisma.shop.updateMany({
      where: { billingCycleStart: { lte: cycleCutoff } },
      data: { monthlyQuestionsUsed: 0, billingCycleStart: now },
    }),
  ]);

  // 3. Enforce expired dunning grace windows and expired standalone trials by pausing with 0 AI credits
  const expiredGraceTenants = await prisma.tenant.findMany({
    where: {
      OR: [
        { subscriptionStatus: "PAST_DUE", graceEndsAt: { lte: now } },
        {
          subscriptionStatus: "TRIALING",
          paymentProvider: { not: "SHOPIFY" },
          graceEndsAt: { lte: now },
        },
      ],
    },
    select: { id: true },
  });

  let graceDowngraded = 0;
  if (expiredGraceTenants.length > 0) {
    const res = await prisma.tenant.updateMany({
      where: {
        id: { in: expiredGraceTenants.map((t) => t.id) },
        subscriptionStatus: { in: ["PAST_DUE", "TRIALING"] },
      },
      data: {
        subscriptionStatus: "PAUSED",
        monthlyQuestionCap: 0,
        graceEndsAt: null,
      },
    });
    graceDowngraded = res.count;

    await Promise.all(
      expiredGraceTenants.map((t) =>
        prisma.auditLog
          .create({
            data: {
              tenantId: t.id,
              actor: "cron:billing-maintenance",
              action: "BILLING_GRACE_EXPIRED",
              resource: t.id,
              metadataJson: JSON.stringify({
                newStatus: "PAUSED",
                monthlyQuestionCap: 0,
              }),
            },
          })
          .catch(() => {}),
      ),
    );
  }

  return {
    tenantsReset: tenantReset.count,
    shopsReset: shopReset.count,
    graceDowngraded,
    overagesReported,
  };
}
