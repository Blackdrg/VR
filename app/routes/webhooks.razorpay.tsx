import type { ActionFunctionArgs } from "react-router";
import prisma from "../db.server";
import {
  type BillingPlanTier,
  updateTenantSubscription,
} from "../services/billing.server";
import {
  clearPendingCheckout,
  verifyRazorpayWebhookSignature,
} from "../services/payment-gateways.server";
import { recordAuditLog } from "../utils/audit.server";

function normalizePlanTier(raw?: string | null): BillingPlanTier {
  const upper = (raw || "").toUpperCase();
  if (upper === "ENTERPRISE") return "ENTERPRISE";
  if (upper === "GROWTH") return "GROWTH";
  if (upper === "PRO") return "PRO";
  return "PRO";
}

export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  const rawBody = await request.text();
  const sig = request.headers.get("x-razorpay-signature");
  if (!verifyRazorpayWebhookSignature(rawBody, sig)) {
    return new Response("Invalid Razorpay signature", { status: 401 });
  }

  let payload: {
    event?: string;
    payload?: {
      subscription?: {
        entity?: {
          id?: string;
          customer_id?: string;
          status?: string;
          notes?: Record<string, string>;
        };
      };
    };
  };
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  const eventName = payload.event || "";
  const sub = payload.payload?.subscription?.entity;
  if (!sub?.id) {
    return new Response(JSON.stringify({ received: true, skipped: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  const tenantFromNotes = sub.notes?.tenantId;
  const tenant = tenantFromNotes
    ? await prisma.tenant.findUnique({
        where: { id: tenantFromNotes },
        select: { id: true, planTier: true },
      })
    : await prisma.tenant.findFirst({
        where: { externalSubscriptionId: sub.id },
        select: { id: true, planTier: true },
      });

  if (tenant) {
    if (
      eventName === "subscription.activated" ||
      eventName === "subscription.charged"
    ) {
      const planTier = normalizePlanTier(sub.notes?.planTier || tenant.planTier);
      await updateTenantSubscription({
        tenantId: tenant.id,
        planTier,
        paymentProvider: "RAZORPAY",
        externalCustomerId: sub.customer_id ?? null,
        externalSubscriptionId: sub.id,
        subscriptionStatus: "ACTIVE",
      });
      await clearPendingCheckout(tenant.id);
      await recordAuditLog({
        tenantId: tenant.id,
        actor: "razorpay_webhook",
        action: "SUBSCRIPTION_ACTIVATED",
        resource: `Tenant:${tenant.id}`,
        metadata: { planTier, subscriptionId: sub.id },
      });
    } else if (
      eventName === "subscription.cancelled" ||
      eventName === "subscription.halted" ||
      eventName === "subscription.pending"
    ) {
      const isCancelled = eventName === "subscription.cancelled";
      const isHalted = eventName === "subscription.halted";
      await updateTenantSubscription({
        tenantId: tenant.id,
        planTier: isCancelled ? "PAUSED" : normalizePlanTier(tenant.planTier),
        subscriptionStatus: isCancelled
          ? "CANCELED"
          : isHalted
            ? "CACHE_ONLY"
            : "PAST_DUE",
        graceEndsAt:
          eventName === "subscription.pending"
            ? new Date(Date.now() + 4 * 24 * 60 * 60 * 1000)
            : null,
      });
      await clearPendingCheckout(tenant.id);
      await recordAuditLog({
        tenantId: tenant.id,
        actor: "razorpay_webhook",
        action: isCancelled
          ? "SUBSCRIPTION_CANCELED"
          : isHalted
            ? "SUBSCRIPTION_CACHE_ONLY"
            : "SUBSCRIPTION_PAST_DUE",
        resource: `Tenant:${tenant.id}`,
        metadata: { eventName, subscriptionId: sub.id },
      });
    }
  }

  return new Response(JSON.stringify({ received: true }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};
