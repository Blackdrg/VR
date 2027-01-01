import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createRazorpaySubscription,
  createStripeCheckoutSession,
} from "../payment-gateways.server";

describe("H2: changing plan updates existing subscription instead of creating a second one", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    process.env.STRIPE_SECRET_KEY = "sk_test_123";
    process.env.STRIPE_PRICE_GROWTH = "price_growth_123";
    process.env.RAZORPAY_KEY_ID = "rzp_test_123";
    process.env.RAZORPAY_KEY_SECRET = "rzp_secret_123";
    process.env.RAZORPAY_PLAN_GROWTH = "plan_growth_123";
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("updates existing Stripe subscription instead of creating a new checkout session", async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            id: "sub_existing_1",
            status: "active",
            items: { data: [{ id: "si_existing_1" }] },
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
      ),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await createStripeCheckoutSession({
      tenantId: "t_1",
      publishableKey: "pk_1",
      planTier: "GROWTH",
      successUrl: "https://localhost:8443/app/billing?ok=1",
      cancelUrl: "https://localhost:8443/app/billing",
      existingSubscriptionId: "sub_existing_1",
    });

    expect(result.sessionId).toBe("sub_existing_1");
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/v1/subscriptions/sub_existing_1"),
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("updates existing Razorpay subscription instead of creating a second subscription", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: "sub_rzp_existing_1", status: "active" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await createRazorpaySubscription({
      tenantId: "t_1",
      planTier: "GROWTH",
      existingSubscriptionId: "sub_rzp_existing_1",
    });

    expect(result.subscriptionId).toBe("sub_rzp_existing_1");
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/v1/subscriptions/sub_rzp_existing_1"),
      expect.objectContaining({ method: "PATCH" }),
    );
  });
});
