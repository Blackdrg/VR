import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import prisma from "../../db.server";
import {
  clearPendingCheckout,
  createRazorpaySubscription,
  createStripeCheckoutSession,
} from "../payment-gateways.server";

describe("H2: PendingCheckout DB lock prevents parallel duplicate first-time subscriptions", () => {
  const originalFetch = globalThis.fetch;
  const stripeTenant = `t-stripe-${Date.now()}`;
  const rzpTenant = `t-rzp-${Date.now()}`;

  beforeEach(() => {
    process.env.STRIPE_SECRET_KEY = "sk_test_h2";
    process.env.STRIPE_PRICE_PRO = "price_pro_h2";
    process.env.RAZORPAY_KEY_ID = "rzp_test_h2";
    process.env.RAZORPAY_KEY_SECRET = "rzp_secret_h2";
    process.env.RAZORPAY_PLAN_PRO = "plan_pro_h2";
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await prisma.pendingCheckout.deleteMany({
      where: { tenantId: { in: [stripeTenant, rzpTenant] } },
    });
  });

  it("5 parallel Stripe first-time checkouts make exactly 1 provider call and allow retry after clear", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 40));
      return new Response(
        JSON.stringify({ id: "cs_once_1", url: "https://checkout.stripe.com/once" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        createStripeCheckoutSession({
          tenantId: stripeTenant,
          publishableKey: "pk_h2",
          planTier: "PRO",
          successUrl: "https://localhost:8443/app/billing?ok=1",
          cancelUrl: "https://localhost:8443/app/billing",
        }),
      ),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(results.every((r) => r.sessionId === "cs_once_1")).toBe(true);

    await clearPendingCheckout(stripeTenant);
    await createStripeCheckoutSession({
      tenantId: stripeTenant,
      publishableKey: "pk_h2",
      planTier: "PRO",
      successUrl: "https://localhost:8443/app/billing?ok=1",
      cancelUrl: "https://localhost:8443/app/billing",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  }, 15_000);

  it("5 parallel Razorpay first-time checkouts make exactly 1 provider call", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 40));
      return new Response(
        JSON.stringify({ id: "sub_rzp_once_1", short_url: "https://rzp.io/once" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        createRazorpaySubscription({
          tenantId: rzpTenant,
          planTier: "PRO",
        }),
      ),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(results.every((r) => r.subscriptionId === "sub_rzp_once_1")).toBe(true);
  }, 15_000);
});
