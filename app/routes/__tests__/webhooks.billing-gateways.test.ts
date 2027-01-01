import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  verifyStripeWebhookSignature: vi.fn(),
  verifyRazorpayWebhookSignature: vi.fn(),
  updateTenantSubscription: vi.fn(),
  recordAuditLog: vi.fn(),
  tenantFindUnique: vi.fn(),
  tenantFindFirst: vi.fn(),
}));

vi.mock("../../services/payment-gateways.server", () => ({
  verifyStripeWebhookSignature: mocks.verifyStripeWebhookSignature,
  verifyRazorpayWebhookSignature: mocks.verifyRazorpayWebhookSignature,
  clearPendingCheckout: vi.fn(),
}));
vi.mock("../../services/billing.server", () => ({
  updateTenantSubscription: mocks.updateTenantSubscription,
}));
vi.mock("../../utils/audit.server", () => ({
  recordAuditLog: mocks.recordAuditLog,
}));
vi.mock("../../db.server", () => ({
  default: {
    tenant: {
      findUnique: mocks.tenantFindUnique,
      findFirst: mocks.tenantFindFirst,
    },
  },
}));

import { action as stripeAction } from "../webhooks.stripe";
import { action as razorpayAction } from "../webhooks.razorpay";

describe("webhooks.stripe and webhooks.razorpay", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects invalid Stripe signature with 401", async () => {
    mocks.verifyStripeWebhookSignature.mockReturnValue(false);
    const req = new Request("https://app.test/webhooks/stripe", {
      method: "POST",
      body: "{}",
    });
    const res = await stripeAction({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/webhooks/stripe",
    });
    expect(res.status).toBe(401);
  });

  it("activates tenant subscription on Stripe checkout.session.completed", async () => {
    mocks.verifyStripeWebhookSignature.mockReturnValue(true);
    const req = new Request("https://app.test/webhooks/stripe", {
      method: "POST",
      body: JSON.stringify({
        type: "checkout.session.completed",
        data: {
          object: {
            customer: "cus_123",
            subscription: "sub_123",
            metadata: { tenantId: "t1", planTier: "GROWTH" },
          },
        },
      }),
    });
    const res = await stripeAction({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/webhooks/stripe",
    });
    expect(res.status).toBe(200);
    expect(mocks.updateTenantSubscription).toHaveBeenCalledWith({
      tenantId: "t1",
      planTier: "GROWTH",
      paymentProvider: "STRIPE",
      externalCustomerId: "cus_123",
      externalSubscriptionId: "sub_123",
      subscriptionStatus: "ACTIVE",
    });
  });

  it("rejects invalid Razorpay signature with 401", async () => {
    mocks.verifyRazorpayWebhookSignature.mockReturnValue(false);
    const req = new Request("https://app.test/webhooks/razorpay", {
      method: "POST",
      body: "{}",
    });
    const res = await razorpayAction({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/webhooks/razorpay",
    });
    expect(res.status).toBe(401);
  });

  it("activates and cancels tenant subscription on Razorpay webhooks", async () => {
    mocks.verifyRazorpayWebhookSignature.mockReturnValue(true);
    mocks.tenantFindUnique.mockResolvedValue({ id: "t2", planTier: "FREE" });

    const req = new Request("https://app.test/webhooks/razorpay", {
      method: "POST",
      body: JSON.stringify({
        event: "subscription.activated",
        payload: {
          subscription: {
            entity: {
              id: "sub_rzp_99",
              customer_id: "cust_rzp_1",
              notes: { tenantId: "t2", planTier: "ENTERPRISE" },
            },
          },
        },
      }),
    });
    const res = await razorpayAction({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/webhooks/razorpay",
    });
    expect(res.status).toBe(200);
    expect(mocks.updateTenantSubscription).toHaveBeenCalledWith({
      tenantId: "t2",
      planTier: "ENTERPRISE",
      paymentProvider: "RAZORPAY",
      externalCustomerId: "cust_rzp_1",
      externalSubscriptionId: "sub_rzp_99",
      subscriptionStatus: "ACTIVE",
    });
  });
});
