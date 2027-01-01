import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearPendingCheckout,
  createRazorpaySubscription,
  createStripeCheckoutSession,
  getGatewayCapabilities,
  verifyRazorpayWebhookSignature,
  verifyStripeWebhookSignature,
} from "../payment-gateways.server";

describe("payment-gateways.server", () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_PRICE_PRO;
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
    delete process.env.RAZORPAY_PLAN_GROWTH;
  });

  it("reports gateway capabilities from env vars", () => {
    expect(getGatewayCapabilities()).toEqual({
      stripeEnabled: false,
      razorpayEnabled: false,
    });
    process.env.STRIPE_SECRET_KEY = "sk_test_123";
    process.env.RAZORPAY_KEY_ID = "rzp_test_123";
    process.env.RAZORPAY_KEY_SECRET = "rzp_secret_123";
    expect(getGatewayCapabilities()).toEqual({
      stripeEnabled: true,
      razorpayEnabled: true,
    });
  });

  it("verifies Stripe webhook signatures and rejects stale or invalid ones", () => {
    const secret = "whsec_test_stripe";
    const body = JSON.stringify({ type: "checkout.session.completed" });
    const ts = Math.floor(Date.now() / 1000);
    const sig = crypto
      .createHmac("sha256", secret)
      .update(`${ts}.${body}`, "utf8")
      .digest("hex");

    expect(verifyStripeWebhookSignature(body, `t=${ts},v1=${sig}`, secret)).toBe(true);
    expect(verifyStripeWebhookSignature(body, `t=${ts - 900},v1=${sig}`, secret)).toBe(false);
    expect(verifyStripeWebhookSignature(body, `t=${ts},v1=deadbeef`, secret)).toBe(false);
  });

  it("verifies Razorpay webhook signatures", () => {
    const secret = "rzp_wh_secret";
    const body = JSON.stringify({ event: "subscription.activated" });
    const sig = crypto
      .createHmac("sha256", secret)
      .update(body, "utf8")
      .digest("hex");

    expect(verifyRazorpayWebhookSignature(body, sig, secret)).toBe(true);
    expect(verifyRazorpayWebhookSignature(body, "bad", secret)).toBe(false);
  });

  it("creates Stripe Checkout and Razorpay Subscription sessions", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_123";
    process.env.STRIPE_PRICE_PRO = "price_pro_123";
    process.env.RAZORPAY_KEY_ID = "rzp_test_123";
    process.env.RAZORPAY_KEY_SECRET = "rzp_sec_123";
    process.env.RAZORPAY_PLAN_GROWTH = "plan_growth_123";

    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: "cs_test_1",
          url: "https://checkout.stripe.com/c/pay/cs_test_1",
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: "sub_rzp_1",
          short_url: "https://rzp.io/i/sub_rzp_1",
        }),
      }) as unknown as typeof fetch;

    await clearPendingCheckout("t1");
    await clearPendingCheckout("t1_rzp");
    const stripe = await createStripeCheckoutSession({
      tenantId: "t1",
      publishableKey: "pk_live_1",
      planTier: "PRO",
      successUrl: "https://app.test/pricing?status=success",
      cancelUrl: "https://app.test/pricing?status=canceled",
    });
    expect(stripe.checkoutUrl).toContain("checkout.stripe.com");

    const rzp = await createRazorpaySubscription({
      tenantId: "t1_rzp",
      planTier: "GROWTH",
    });
    expect(rzp.checkoutUrl).toContain("rzp.io");
  });
});
