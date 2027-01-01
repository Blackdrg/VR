import crypto from "node:crypto";
import prisma from "../db.server";
import type { BillingPlanTier } from "./billing.server";

const PENDING_CHECKOUT_TTL_MS = 15 * 60 * 1000;

async function acquirePendingCheckout(
  tenantId: string,
  provider: "STRIPE" | "RAZORPAY",
  planTier: string,
): Promise<
  | { acquired: true; idempotencyKey: string }
  | { acquired: false; checkoutUrl: string; sessionId: string }
> {
  await prisma.pendingCheckout.deleteMany({
    where: {
      tenantId,
      OR: [{ expiresAt: { lt: new Date() } }, { status: "failed" }],
    },
  });

  try {
    const created = await prisma.pendingCheckout.create({
      data: {
        tenantId,
        provider,
        planTier,
        idempotencyKey: crypto.randomUUID(),
        expiresAt: new Date(Date.now() + PENDING_CHECKOUT_TTL_MS),
      },
    });
    return { acquired: true, idempotencyKey: created.idempotencyKey };
  } catch (err: unknown) {
    const code =
      typeof err === "object" && err !== null && "code" in err
        ? (err as { code?: string }).code
        : undefined;
    if (code !== "P2002") throw err;

    for (let i = 0; i < 20; i++) {
      const existing = await prisma.pendingCheckout.findUnique({
        where: { tenantId },
      });
      if (existing?.checkoutUrl && existing?.sessionId) {
        return {
          acquired: false,
          checkoutUrl: existing.checkoutUrl,
          sessionId: existing.sessionId,
        };
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error("Checkout already in progress for this tenant. Please retry.");
  }
}

export async function clearPendingCheckout(tenantId: string): Promise<void> {
  await prisma.pendingCheckout.deleteMany({ where: { tenantId } }).catch(() => {});
}

export type PaymentGateway = "STRIPE" | "RAZORPAY";

export interface GatewayCapabilities {
  stripeEnabled: boolean;
  razorpayEnabled: boolean;
}

export function getGatewayCapabilities(): GatewayCapabilities {
  const stripeKey = process.env.STRIPE_SECRET_KEY || "";
  const rzpId = process.env.RAZORPAY_KEY_ID || "";
  const rzpSecret = process.env.RAZORPAY_KEY_SECRET || "";
  return {
    stripeEnabled: Boolean(stripeKey && !stripeKey.includes("your_")),
    razorpayEnabled: Boolean(
      rzpId && rzpSecret && !rzpId.includes("your_") && !rzpSecret.includes("your_"),
    ),
  };
}

function getStripePriceId(tier: BillingPlanTier): string {
  if (tier === "PRO") return process.env.STRIPE_PRICE_PRO || "";
  if (tier === "GROWTH") return process.env.STRIPE_PRICE_GROWTH || "";
  if (tier === "ENTERPRISE") return process.env.STRIPE_PRICE_ENTERPRISE || "";
  return "";
}

function getRazorpayPlanId(tier: BillingPlanTier): string {
  if (tier === "PRO") return process.env.RAZORPAY_PLAN_PRO || "";
  if (tier === "GROWTH") return process.env.RAZORPAY_PLAN_GROWTH || "";
  if (tier === "ENTERPRISE") return process.env.RAZORPAY_PLAN_ENTERPRISE || "";
  return "";
}

/**
 * Creates a Stripe Checkout Session for a non-Shopify tenant subscription.
 */
export async function createStripeCheckoutSession(params: {
  tenantId: string;
  publishableKey: string;
  planTier: BillingPlanTier;
  successUrl: string;
  cancelUrl: string;
  customerEmail?: string | null;
  existingSubscriptionId?: string | null;
}): Promise<{ checkoutUrl: string; sessionId: string }> {
  const secretKey = process.env.STRIPE_SECRET_KEY || "";
  const priceId = getStripePriceId(params.planTier);
  if (!secretKey || !priceId) {
    throw new Error(
      `Stripe is not configured for ${params.planTier} (set STRIPE_SECRET_KEY and STRIPE_PRICE_${params.planTier}).`,
    );
  }

  if (params.existingSubscriptionId) {
    const subRes = await fetch(
      `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(params.existingSubscriptionId)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${secretKey}`,
        },
      },
    );
    const subData = (await subRes.json()) as {
      id?: string;
      items?: { data?: Array<{ id?: string }> };
      error?: { message?: string };
    };
    const itemId = subData.items?.data?.[0]?.id;
    if (!subRes.ok || !itemId) {
      throw new Error(
        subData.error?.message || `Failed to load Stripe subscription item (${subRes.status})`,
      );
    }

    const updateForm = new URLSearchParams();
    updateForm.set("items[0][id]", itemId);
    updateForm.set("items[0][price]", priceId);
    updateForm.set("metadata[tenantId]", params.tenantId);
    updateForm.set("metadata[planTier]", params.planTier);
    updateForm.set("proration_behavior", "create_prorations");
    const updateRes = await fetch(
      `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(params.existingSubscriptionId)}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secretKey}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: updateForm.toString(),
      },
    );
    const updated = (await updateRes.json()) as { id?: string; error?: { message?: string } };
    if (!updateRes.ok || !updated.id) {
      throw new Error(
        updated.error?.message || `Stripe subscription update failed (${updateRes.status})`,
      );
    }
    return { checkoutUrl: params.successUrl, sessionId: updated.id };
  }

  const form = new URLSearchParams();
  form.set("mode", "subscription");
  form.set("line_items[0][price]", priceId);
  form.set("line_items[0][quantity]", "1");
  form.set("success_url", params.successUrl);
  form.set("cancel_url", params.cancelUrl);
  form.set("client_reference_id", params.tenantId);
  form.set("metadata[tenantId]", params.tenantId);
  form.set("metadata[planTier]", params.planTier);
  if (process.env.STRIPE_AUTOMATIC_TAX === "true") {
    form.set("automatic_tax[enabled]", "true");
    form.set("tax_id_collection[enabled]", "true");
    form.set("billing_address_collection", "required");
  }
  form.set("subscription_data[trial_period_days]", "14");
  form.set("subscription_data[metadata][tenantId]", params.tenantId);
  form.set("subscription_data[metadata][planTier]", params.planTier);
  if (params.customerEmail) {
    form.set("customer_email", params.customerEmail);
  }

  const lock = await acquirePendingCheckout(params.tenantId, "STRIPE", params.planTier);
  if (!lock.acquired) {
    return { checkoutUrl: lock.checkoutUrl, sessionId: lock.sessionId };
  }

  try {
    const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "Idempotency-Key": lock.idempotencyKey,
      },
      body: form.toString(),
    });

    const data = (await res.json()) as {
      id?: string;
      url?: string;
      error?: { message?: string };
    };
    if (!res.ok || !data.url || !data.id) {
      throw new Error(
        data.error?.message || `Stripe Checkout failed (${res.status})`,
      );
    }

    await prisma.pendingCheckout.update({
      where: { tenantId: params.tenantId },
      data: { checkoutUrl: data.url, sessionId: data.id },
    });

    return { checkoutUrl: data.url, sessionId: data.id };
  } catch (err) {
    await clearPendingCheckout(params.tenantId);
    throw err;
  }
}

/**
 * Creates a Stripe Billing Portal session for managing an existing subscription.
 */
export async function createStripePortalSession(params: {
  customerId: string;
  returnUrl: string;
}): Promise<{ portalUrl: string }> {
  const secretKey = process.env.STRIPE_SECRET_KEY || "";
  if (!secretKey) {
    throw new Error("STRIPE_SECRET_KEY is not configured.");
  }

  const form = new URLSearchParams();
  form.set("customer", params.customerId);
  form.set("return_url", params.returnUrl);

  const res = await fetch("https://api.stripe.com/v1/billing_portal/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: form.toString(),
  });

  const data = (await res.json()) as {
    url?: string;
    error?: { message?: string };
  };
  if (!res.ok || !data.url) {
    throw new Error(
      data.error?.message || `Stripe Portal failed (${res.status})`,
    );
  }
  return { portalUrl: data.url };
}

/**
 * Verifies a Stripe webhook `stripe-signature` header (`t=...,v1=...`) using HMAC-SHA256.
 */
export function verifyStripeWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  webhookSecret = process.env.STRIPE_WEBHOOK_SECRET || "",
  toleranceSeconds = 300,
): boolean {
  if (!webhookSecret || !signatureHeader) return false;

  const parts = Object.fromEntries(
    signatureHeader.split(",").map((kv) => {
      const idx = kv.indexOf("=");
      return idx > 0
        ? [kv.slice(0, idx).trim(), kv.slice(idx + 1).trim()]
        : ["", ""];
    }),
  );

  const timestamp = Number(parts.t);
  const v1 = parts.v1;
  if (!Number.isFinite(timestamp) || !v1) return false;

  const age = Math.abs(Math.floor(Date.now() / 1000) - timestamp);
  if (age > toleranceSeconds) return false;

  const signedPayload = `${timestamp}.${rawBody}`;
  const expected = crypto
    .createHmac("sha256", webhookSecret)
    .update(signedPayload, "utf8")
    .digest("hex");

  const a = Buffer.from(v1, "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Creates a Razorpay Subscription checkout link (hosted `short_url`) for INR/global cards & UPI.
 */
export async function createRazorpaySubscription(params: {
  tenantId: string;
  planTier: BillingPlanTier;
  totalCount?: number;
  existingSubscriptionId?: string | null;
}): Promise<{ checkoutUrl: string; subscriptionId: string }> {
  const keyId = process.env.RAZORPAY_KEY_ID || "";
  const keySecret = process.env.RAZORPAY_KEY_SECRET || "";
  const planId = getRazorpayPlanId(params.planTier);
  if (!keyId || !keySecret || !planId) {
    throw new Error(
      `Razorpay is not configured for ${params.planTier} (set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and RAZORPAY_PLAN_${params.planTier}).`,
    );
  }

  const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  if (params.existingSubscriptionId) {
    const patchRes = await fetch(
      `https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(params.existingSubscriptionId)}`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          plan_id: planId,
          schedule_change_at: "now",
        }),
      },
    );
    const updated = (await patchRes.json()) as {
      id?: string;
      error?: { description?: string };
    };
    if (!patchRes.ok || !updated.id) {
      throw new Error(
        updated.error?.description || `Razorpay subscription update failed (${patchRes.status})`,
      );
    }
    return { checkoutUrl: "", subscriptionId: updated.id };
  }
  const lock = await acquirePendingCheckout(params.tenantId, "RAZORPAY", params.planTier);
  if (!lock.acquired) {
    return { checkoutUrl: lock.checkoutUrl, subscriptionId: lock.sessionId };
  }

  try {
    const res = await fetch("https://api.razorpay.com/v1/subscriptions", {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        plan_id: planId,
        total_count: params.totalCount ?? 120,
        customer_notify: 1,
        notes: {
          tenantId: params.tenantId,
          planTier: params.planTier,
        },
      }),
    });

    const data = (await res.json()) as {
      id?: string;
      short_url?: string;
      error?: { description?: string };
    };
    if (!res.ok || !data.id || !data.short_url) {
      throw new Error(
        data.error?.description || `Razorpay subscription failed (${res.status})`,
      );
    }

    await prisma.pendingCheckout.update({
      where: { tenantId: params.tenantId },
      data: { checkoutUrl: data.short_url, sessionId: data.id },
    });

    return { checkoutUrl: data.short_url, subscriptionId: data.id };
  } catch (err) {
    await clearPendingCheckout(params.tenantId);
    throw err;
  }
}

/**
 * Verifies Razorpay webhook `x-razorpay-signature` header using HMAC-SHA256.
 */
export function verifyRazorpayWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || "",
): boolean {
  if (!webhookSecret || !signatureHeader) return false;

  const expected = crypto
    .createHmac("sha256", webhookSecret)
    .update(rawBody, "utf8")
    .digest("hex");

  const a = Buffer.from(signatureHeader.trim(), "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}
