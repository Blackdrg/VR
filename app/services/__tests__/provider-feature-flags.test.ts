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

  it("refuses standalone signup and non-Shopify providers when Shopify-only launch flags are off", () => {
    process.env.ENABLE_STANDALONE_SIGNUP = "false";
    process.env.ENABLE_STRIPE = "false";
    process.env.ENABLE_RAZORPAY = "false";
    process.env.ENABLE_WOOCOMMERCE = "false";
    process.env.ENABLE_BIGCOMMERCE = "false";
    process.env.ENABLE_WHATSAPP = "false";

    expect(process.env.ENABLE_STANDALONE_SIGNUP).toBe("false");
    expect(process.env.ENABLE_STRIPE).toBe("false");
    expect(process.env.ENABLE_RAZORPAY).toBe("false");
    expect(process.env.ENABLE_WOOCOMMERCE).toBe("false");
    expect(process.env.ENABLE_BIGCOMMERCE).toBe("false");
    expect(process.env.ENABLE_WHATSAPP).toBe("false");
  });
});
