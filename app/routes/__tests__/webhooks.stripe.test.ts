import { describe, expect, it } from "vitest";
import { mapStripeSubscriptionStatus } from "../webhooks.stripe";

describe("H1: Stripe subscription status mapping", () => {
  it("never maps incomplete, incomplete_expired, paused, or unknown to ACTIVE", () => {
    expect(mapStripeSubscriptionStatus("incomplete", "customer.subscription.updated")).not.toBe("ACTIVE");
    expect(mapStripeSubscriptionStatus("incomplete_expired", "customer.subscription.updated")).toBe("CANCELED");
    expect(mapStripeSubscriptionStatus("paused", "customer.subscription.updated")).toBe("PAUSED");
    expect(mapStripeSubscriptionStatus("some_future_status", "customer.subscription.updated")).toBe("PAUSED");
  });

  it("maps active, trialing, past_due, unpaid, canceled accurately", () => {
    expect(mapStripeSubscriptionStatus("active", "customer.subscription.updated")).toBe("ACTIVE");
    expect(mapStripeSubscriptionStatus("trialing", "customer.subscription.updated")).toBe("TRIALING");
    expect(mapStripeSubscriptionStatus("past_due", "customer.subscription.updated")).toBe("PAST_DUE");
    expect(mapStripeSubscriptionStatus("unpaid", "customer.subscription.updated")).toBe("CACHE_ONLY");
    expect(mapStripeSubscriptionStatus("canceled", "customer.subscription.updated")).toBe("CANCELED");
    expect(mapStripeSubscriptionStatus("active", "customer.subscription.deleted")).toBe("CANCELED");
  });
});
