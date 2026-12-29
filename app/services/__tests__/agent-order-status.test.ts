import { describe, expect, it, vi } from "vitest";

const mockAdminGraphql = vi.fn();

vi.mock("../../shopify.server", () => ({
  unauthenticated: {
    admin: vi.fn().mockResolvedValue({
      admin: { graphql: (...args: unknown[]) => mockAdminGraphql(...args) },
    }),
  },
}));

vi.mock("../../db.server", () => ({
  default: {
    shop: {
      findUnique: vi.fn().mockResolvedValue({
        policyContext: {
          shippingPolicy: "Cash on Delivery (COD) is available on orders under ₹5,000 with a ₹50 COD fee.",
          refundPolicy: "14-day returns.",
        },
        storePages: [],
      }),
    },
  },
}));

import { executeOrderStatusLookup } from "../agent.server";

describe("agent order status & identity verification", () => {
  it("disables web order lookup until email OTP verification is implemented", async () => {
    const res = await executeOrderStatusLookup({
      shopDomain: "test.myshopify.com",
      platform: "SHOPIFY",
      channel: "WEB",
      orderNumber: "#1001",
      customerEmail: "real@example.com",
    });

    expect(res.verified).toBe(false);
    expect(res.error).toMatch(/disabled|one-time code/i);
    expect(mockAdminGraphql).not.toHaveBeenCalled();
  });

  it("refuses to return order details when only orderNumber is provided", async () => {
    const res = await executeOrderStatusLookup({
      shopDomain: "test.myshopify.com",
      platform: "SHOPIFY",
      channel: "WHATSAPP",
      orderNumber: "#1001",
    });

    expect(res.verified).toBe(false);
    expect(res.error).toMatch(/email|phone|verif/i);
    expect(mockAdminGraphql).not.toHaveBeenCalled();
  });

  it("refuses to return order details when email does not match", async () => {
    mockAdminGraphql.mockResolvedValueOnce({
      json: async () => ({
        data: {
          orders: {
            nodes: [
              {
                name: "#1001",
                email: "real@example.com",
                phone: "+919876543210",
                displayFulfillmentStatus: "FULFILLED",
                displayFinancialStatus: "PAID",
                fulfillments: [],
              },
            ],
          },
        },
      }),
    });

    const res = await executeOrderStatusLookup({
      shopDomain: "test.myshopify.com",
      platform: "SHOPIFY",
      channel: "WHATSAPP",
      orderNumber: "#1001",
      customerEmail: "wrong@example.com",
    });

    expect(res.verified).toBe(false);
    expect(res).not.toHaveProperty("fulfillmentStatus");
  });

  it("returns order status when email matches", async () => {
    mockAdminGraphql.mockResolvedValueOnce({
      json: async () => ({
        data: {
          orders: {
            nodes: [
              {
                name: "#1001",
                email: "Real@Example.com",
                phone: "+919876543210",
                displayFulfillmentStatus: "FULFILLED",
                displayFinancialStatus: "PAID",
                fulfillments: [
                  { trackingInfo: [{ number: "TRK123", url: "https://track.example/TRK123", company: "BlueDart" }] },
                ],
              },
            ],
          },
        },
      }),
    });

    const res = await executeOrderStatusLookup({
      shopDomain: "test.myshopify.com",
      platform: "SHOPIFY",
      channel: "WHATSAPP",
      orderNumber: "#1001",
      customerEmail: "real@example.com",
    });

    expect(res.verified).toBe(true);
    expect(res.fulfillmentStatus).toBe("FULFILLED");
    expect(res.tracking?.[0]?.number).toBe("TRK123");
  });

  it("only returns WhatsApp order details when sender phone matches", async () => {
    mockAdminGraphql.mockResolvedValueOnce({
      json: async () => ({
        data: {
          orders: {
            nodes: [
              {
                name: "#1002",
                email: "buyer@example.com",
                phone: "+919876543210",
                displayFulfillmentStatus: "UNFULFILLED",
                displayFinancialStatus: "PAID",
                fulfillments: [],
              },
            ],
          },
        },
      }),
    });

    const wrongPhone = await executeOrderStatusLookup({
      shopDomain: "test.myshopify.com",
      platform: "SHOPIFY",
      channel: "WHATSAPP",
      orderNumber: "#1002",
      customerPhone: "+911111111111",
    });
    expect(wrongPhone.verified).toBe(false);
  });
});
