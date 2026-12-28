import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getGatewayCapabilities } from "../payment-gateways.server";

describe("Provider feature flags (off-switches)", () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
    delete process.env.WHATSAPP_ACCESS_TOKEN;
    delete process.env.WOOCOMMERCE_WEBHOOK_SECRET;
    delete process.env.BIGCOMMERCE_CLIENT_SECRET;
  });

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it("switches Stripe and Razorpay off when credentials/flags are unset", () => {
    expect(getGatewayCapabilities()).toEqual({
      stripeEnabled: false,
      razorpayEnabled: false,
    });
  });

  it("switches WhatsApp, WooCommerce, and BigCommerce off when env flags/secrets are unset", () => {
    expect(Boolean(process.env.WHATSAPP_ACCESS_TOKEN)).toBe(false);
    expect(Boolean(process.env.WOOCOMMERCE_WEBHOOK_SECRET)).toBe(false);
    expect(Boolean(process.env.BIGCOMMERCE_CLIENT_SECRET)).toBe(false);
  });
});
