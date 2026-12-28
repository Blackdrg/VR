import crypto from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import prisma from "../../db.server";
import {
  createRazorpaySubscription,
  createStripeCheckoutSession,
} from "../../services/payment-gateways.server";
import { action as stripeWebhookAction } from "../webhooks.stripe";
import { action as razorpayWebhookAction } from "../webhooks.razorpay";

function signStripePayload(rawBody: string, secret: string): string {
  const timestamp = Math.floor(Date.now() / 1000);
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
  return `t=${timestamp},v1=${sig}`;
}

function signRazorpayPayload(rawBody: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
}

describe("Checkout lock release via real payment webhooks, expiry, and provider API errors", () => {
  const originalFetch = globalThis.fetch;
  const suffix = Date.now();
  const stripeTenantId = `t-wh-stripe-${suffix}`;
  const rzpTenantId = `t-wh-rzp-${suffix}`;
  const expiredTenantId = `t-wh-exp-${suffix}`;
  const errorTenantId = `t-wh-err-${suffix}`;

  beforeEach(async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_lock";
    process.env.STRIPE_PRICE_PRO = "price_pro_lock";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_lock";
    process.env.RAZORPAY_KEY_ID = "rzp_test_lock";
    process.env.RAZORPAY_KEY_SECRET = "rzp_secret_lock";
    process.env.RAZORPAY_PLAN_PRO = "plan_pro_lock";
    process.env.RAZORPAY_WEBHOOK_SECRET = "rzp_whsec_lock";

    await prisma.tenant.upsert({
      where: { id: stripeTenantId },
      update: {},
      create: {
        id: stripeTenantId,
        name: "Stripe Lock Test",
        planTier: "PRO",
        subscriptionStatus: "TRIALING",
        publishableKey: `pk_${stripeTenantId}`,
      },
    });
    await prisma.tenant.upsert({
      where: { id: rzpTenantId },
      update: {},
      create: {
        id: rzpTenantId,
        name: "Razorpay Lock Test",
        planTier: "PRO",
        subscriptionStatus: "TRIALING",
        publishableKey: `pk_${rzpTenantId}`,
      },
    });
  });

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
    await prisma.pendingCheckout.deleteMany({
      where: {
        tenantId: {
          in: [stripeTenantId, rzpTenantId, expiredTenantId, errorTenantId],
        },
      },
    });
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({
      where: { tenantId: { in: [stripeTenantId, rzpTenantId] } },
    });
    await prisma.tenant.deleteMany({
      where: { id: { in: [stripeTenantId, rzpTenantId] } },
    });
  });

  it("releases checkout lock on real Stripe checkout.session.completed webhook", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ id: "cs_lock_ok", url: "https://checkout.stripe.com/ok" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    ) as unknown as typeof fetch;

    await createStripeCheckoutSession({
      tenantId: stripeTenantId,
      publishableKey: "pk_test",
      planTier: "PRO",
      successUrl: "https://localhost:8443/app/billing?ok=1",
      cancelUrl: "https://localhost:8443/app/billing",
    });

    expect(
      await prisma.pendingCheckout.findUnique({ where: { tenantId: stripeTenantId } }),
    ).not.toBeNull();

    const body = JSON.stringify({
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_lock_ok",
          customer: "cus_lock_1",
          subscription: "sub_lock_1",
          metadata: { tenantId: stripeTenantId, planTier: "PRO" },
        },
      },
    });
    const req = new Request("https://localhost:8443/webhooks/stripe", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "stripe-signature": signStripePayload(body, process.env.STRIPE_WEBHOOK_SECRET!),
      },
      body,
    });

    const res = await stripeWebhookAction({ request: req, params: {}, context: {} } as never);
    expect(res.status).toBe(200);

    expect(
      await prisma.pendingCheckout.findUnique({ where: { tenantId: stripeTenantId } }),
    ).toBeNull();
  });

  it("releases checkout lock on real Stripe checkout.session.async_payment_failed webhook", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ id: "cs_lock_fail", url: "https://checkout.stripe.com/fail" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    ) as unknown as typeof fetch;

    await createStripeCheckoutSession({
      tenantId: stripeTenantId,
      publishableKey: "pk_test",
      planTier: "PRO",
      successUrl: "https://localhost:8443/app/billing?ok=1",
      cancelUrl: "https://localhost:8443/app/billing",
    });

    const body = JSON.stringify({
      type: "checkout.session.async_payment_failed",
      data: {
        object: {
          id: "cs_lock_fail",
          metadata: { tenantId: stripeTenantId, planTier: "PRO" },
        },
      },
    });
    const req = new Request("https://localhost:8443/webhooks/stripe", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "stripe-signature": signStripePayload(body, process.env.STRIPE_WEBHOOK_SECRET!),
      },
      body,
    });

    const res = await stripeWebhookAction({ request: req, params: {}, context: {} } as never);
    expect(res.status).toBe(200);

    expect(
      await prisma.pendingCheckout.findUnique({ where: { tenantId: stripeTenantId } }),
    ).toBeNull();
  });

  it("releases checkout lock on real Razorpay subscription.activated and subscription.cancelled webhooks", async () => {
    globalThis.fetch = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({ id: "sub_rzp_lock_1", short_url: "https://rzp.io/lock1" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    ) as unknown as typeof fetch;

    await createRazorpaySubscription({ tenantId: rzpTenantId, planTier: "PRO" });
    expect(
      await prisma.pendingCheckout.findUnique({ where: { tenantId: rzpTenantId } }),
    ).not.toBeNull();

    const okBody = JSON.stringify({
      event: "subscription.activated",
      payload: {
        subscription: {
          entity: {
            id: "sub_rzp_lock_1",
            customer_id: "cust_rzp_1",
            notes: { tenantId: rzpTenantId, planTier: "PRO" },
          },
        },
      },
    });
    const okRes = await razorpayWebhookAction({
      request: new Request("https://localhost:8443/webhooks/razorpay", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-razorpay-signature": signRazorpayPayload(okBody, process.env.RAZORPAY_WEBHOOK_SECRET!),
        },
        body: okBody,
      }),
      params: {},
      context: {},
    } as never);
    expect(okRes.status).toBe(200);
    expect(
      await prisma.pendingCheckout.findUnique({ where: { tenantId: rzpTenantId } }),
    ).toBeNull();

    // Re-acquire lock, then test failure/cancellation webhook
    await createRazorpaySubscription({ tenantId: rzpTenantId, planTier: "PRO" });
    const failBody = JSON.stringify({
      event: "subscription.cancelled",
      payload: {
        subscription: {
          entity: {
            id: "sub_rzp_lock_1",
            notes: { tenantId: rzpTenantId, planTier: "PRO" },
          },
        },
      },
    });
    const failRes = await razorpayWebhookAction({
      request: new Request("https://localhost:8443/webhooks/razorpay", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-razorpay-signature": signRazorpayPayload(failBody, process.env.RAZORPAY_WEBHOOK_SECRET!),
        },
        body: failBody,
      }),
      params: {},
      context: {},
    } as never);
    expect(failRes.status).toBe(200);
    expect(
      await prisma.pendingCheckout.findUnique({ where: { tenantId: rzpTenantId } }),
    ).toBeNull();
  });

  it("expires an abandoned PendingCheckout lock so a new checkout can proceed", async () => {
    await prisma.pendingCheckout.create({
      data: {
        tenantId: expiredTenantId,
        provider: "STRIPE",
        planTier: "PRO",
        idempotencyKey: "expired-key-1",
        checkoutUrl: "https://checkout.stripe.com/stale",
        sessionId: "cs_stale",
        expiresAt: new Date(Date.now() - 60_000),
      },
    });

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ id: "cs_fresh", url: "https://checkout.stripe.com/fresh" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await createStripeCheckoutSession({
      tenantId: expiredTenantId,
      publishableKey: "pk_test",
      planTier: "PRO",
      successUrl: "https://localhost:8443/app/billing?ok=1",
      cancelUrl: "https://localhost:8443/app/billing",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.sessionId).toBe("cs_fresh");
  });

  it("releases checkout lock on provider API error and allows retry", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: "Stripe 500" } }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ id: "cs_retry_ok", url: "https://checkout.stripe.com/retry" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      createStripeCheckoutSession({
        tenantId: errorTenantId,
        publishableKey: "pk_test",
        planTier: "PRO",
        successUrl: "https://localhost:8443/app/billing?ok=1",
        cancelUrl: "https://localhost:8443/app/billing",
      }),
    ).rejects.toThrow("Stripe 500");

    expect(
      await prisma.pendingCheckout.findUnique({ where: { tenantId: errorTenantId } }),
    ).toBeNull();

    const retry = await createStripeCheckoutSession({
      tenantId: errorTenantId,
      publishableKey: "pk_test",
      planTier: "PRO",
      successUrl: "https://localhost:8443/app/billing?ok=1",
      cancelUrl: "https://localhost:8443/app/billing",
    });
    expect(retry.sessionId).toBe("cs_retry_ok");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
