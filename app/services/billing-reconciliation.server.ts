import prisma from "../db.server";
import type { BillingPlanTier } from "./billing.server";

const PLAN_CAPS: Record<string, number> = {
  PAUSED: 0,
  STARTER: 250,
  PRO: 3000,
  GROWTH: 8000,
  ENTERPRISE: 50000,
};

export interface ReconciliationResult {
  tenantId: string;
  healed: boolean;
  previousStatus: string;
  newStatus: string;
  previousPlan: string;
  newPlan: string;
}

/**
 * Reconciles a tenant's local subscription status against Stripe or Razorpay
 * to heal missed webhooks or state drift.
 */
export async function reconcileTenantBillingState(
  tenantId: string,
): Promise<ReconciliationResult | null> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      id: true,
      planTier: true,
      subscriptionStatus: true,
      paymentProvider: true,
      externalSubscriptionId: true,
    },
  });
  if (!tenant || !tenant.externalSubscriptionId) return null;

  let remoteStatus: string | null = null;
  if (tenant.paymentProvider === "STRIPE" && process.env.STRIPE_SECRET_KEY) {
    const res = await fetch(
      `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(tenant.externalSubscriptionId)}`,
      {
        headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` },
      },
    );
    if (res.ok) {
      const data = (await res.json()) as { status?: string };
      remoteStatus = data.status ?? null;
    }
  } else if (
    tenant.paymentProvider === "RAZORPAY" &&
    process.env.RAZORPAY_KEY_ID &&
    process.env.RAZORPAY_KEY_SECRET
  ) {
    const auth = Buffer.from(
      `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`,
    ).toString("base64");
    const res = await fetch(
      `https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(tenant.externalSubscriptionId)}`,
      {
        headers: { Authorization: `Basic ${auth}` },
      },
    );
    if (res.ok) {
      const data = (await res.json()) as { status?: string };
      remoteStatus = data.status ?? null;
    }
  }

  if (!remoteStatus) return null;

  const normalized = remoteStatus.toUpperCase();
  const isCanceled = normalized === "CANCELED" || normalized === "CANCELLED";
  const nextStatus = isCanceled ? "CANCELED" : normalized === "ACTIVE" ? "ACTIVE" : tenant.subscriptionStatus;
  const nextPlan = (isCanceled ? "PAUSED" : tenant.planTier) as BillingPlanTier;
  const healed = nextStatus !== tenant.subscriptionStatus || nextPlan !== tenant.planTier;

  if (healed) {
    const cap = PLAN_CAPS[nextPlan] ?? 0;
    await prisma.tenant.update({
      where: { id: tenant.id },
      data: {
        subscriptionStatus: nextStatus,
        planTier: nextPlan,
        monthlyQuestionCap: cap,
      },
    });
  }

  return {
    tenantId: tenant.id,
    healed,
    previousStatus: tenant.subscriptionStatus,
    newStatus: nextStatus,
    previousPlan: tenant.planTier,
    newPlan: nextPlan,
  };
}
