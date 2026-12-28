import type { ActionFunctionArgs } from "react-router";
import prisma from "../db.server";
import {
  type BillingPlanTier,
  updateTenantSubscription,
} from "../services/billing.server";
import {
  clearPendingCheckout,
  verifyStripeWebhookSignature,
} from "../services/payment-gateways.server";
import { recordAuditLog } from "../utils/audit.server";

function normalizePlanTier(raw?: string | null): BillingPlanTier {
  const upper = (raw || "").toUpperCase();
  if (upper === "ENTERPRISE") return "ENTERPRISE";
  if (upper === "GROWTH") return "GROWTH";
  if (upper === "PRO") return "PRO";
  return "PRO";
}

export function mapStripeSubscriptionStatus(
  status: string | undefined,
  eventType: string,
): "ACTIVE" | "TRIALING" | "PAST_DUE" | "CACHE_ONLY" | "PAUSED" | "CANCELED" {
  if (eventType === "customer.subscription.deleted") {
    return "CANCELED";
  }
  switch (status) {
    case "active":
      return "ACTIVE";
    case "trialing":
      return "TRIALING";
    case "past_due":
      return "PAST_DUE";
    case "unpaid":
      return "CACHE_ONLY";
    case "canceled":
    case "incomplete_expired":
      return "CANCELED";
    case "paused":
    case "incomplete":
    default:
      return "PAUSED";
  }
}

export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  const rawBody = await request.text();
  const sig = request.headers.get("stripe-signature");
  if (!verifyStripeWebhookSignature(rawBody, sig)) {
    return new Response("Invalid Stripe signature", { status: 401 });
  }

  let event: {
    type?: string;
    data?: {
      object?: {
        id?: string;
        customer?: string;
        subscription?: string;
        status?: string;
        client_reference_id?: string;
        metadata?: Record<string, string>;
      };
    };
  };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  const obj = event.data?.object ?? {};
  const eventType = event.type || "";

  if (eventType === "checkout.session.completed") {
    const tenantId = obj.metadata?.tenantId || obj.client_reference_id;
    if (tenantId) {
      const planTier = normalizePlanTier(obj.metadata?.planTier);
      await updateTenantSubscription({
        tenantId,
        planTier,
        paymentProvider: "STRIPE",
        externalCustomerId: obj.customer ?? null,
        externalSubscriptionId: obj.subscription ?? null,
        subscriptionStatus: "ACTIVE",
      });
      await clearPendingCheckout(tenantId);
      await recordAuditLog({
        tenantId,
        actor: "stripe_webhook",
        action: "SUBSCRIPTION_ACTIVATED",
        resource: `Tenant:${tenantId}`,
        metadata: { planTier, subscriptionId: obj.subscription },
      });
    }
  } else if (
    eventType === "customer.subscription.updated" ||
    eventType === "customer.subscription.deleted"
  ) {
    const subId = obj.id;
    const tenant = subId
      ? await prisma.tenant.findFirst({
          where: { externalSubscriptionId: subId },
          select: { id: true, planTier: true },
        })
      : null;

    if (tenant) {
      const mappedStatus = mapStripeSubscriptionStatus(obj.status, eventType);
      const isDeleted = mappedStatus === "CANCELED";
      const isPastDue = mappedStatus === "PAST_DUE";

      await updateTenantSubscription({
        tenantId: tenant.id,
        planTier: isDeleted
          ? "PAUSED"
          : normalizePlanTier(obj.metadata?.planTier || tenant.planTier),
        subscriptionStatus: mappedStatus,
        graceEndsAt: isPastDue
          ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
          : null,
      });
      await recordAuditLog({
        tenantId: tenant.id,
        actor: "stripe_webhook",
        action: isDeleted ? "SUBSCRIPTION_CANCELED" : "SUBSCRIPTION_UPDATED",
        resource: `Tenant:${tenant.id}`,
        metadata: { status: obj.status },
      });
    }
  } else if (eventType === "invoice.paid" && obj.subscription) {
    const tenant = await prisma.tenant.findFirst({
      where: { externalSubscriptionId: obj.subscription },
      select: { id: true, planTier: true },
    });
    if (tenant) {
      await updateTenantSubscription({
        tenantId: tenant.id,
        planTier: normalizePlanTier(tenant.planTier),
        subscriptionStatus: "ACTIVE",
        graceEndsAt: null,
        resetCycleUsage: true,
      });
    }
  } else if (eventType === "invoice.payment_failed" && obj.subscription) {
    const tenant = await prisma.tenant.findFirst({
      where: { externalSubscriptionId: obj.subscription },
      select: { id: true, planTier: true },
    });
    if (tenant) {
      await updateTenantSubscription({
        tenantId: tenant.id,
        planTier: normalizePlanTier(tenant.planTier),
        subscriptionStatus: "PAST_DUE",
        graceEndsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      });
      await clearPendingCheckout(tenant.id);
    }
  } else if (
    eventType === "checkout.session.expired" ||
    eventType === "checkout.session.async_payment_failed"
  ) {
    const tenantId = obj.metadata?.tenantId || obj.client_reference_id;
    if (tenantId) {
      await clearPendingCheckout(tenantId);
    }
  }

  return new Response(JSON.stringify({ received: true }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};
