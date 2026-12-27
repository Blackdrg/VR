import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import prisma from "../../db.server";
import { createStripeCheckoutSession } from "../payment-gateways.server";
import { isDuplicateWebhook, markWebhookProcessed } from "../../utils/webhook-dedup.server";

describe("Stage 2: Concurrency checks for H2 and H6", () => {
  const originalFetch = globalThis.fetch;
  const webhookId = `wh-conc-${Date.now()}`;

  beforeEach(() => {
    process.env.STRIPE_SECRET_KEY = "sk_test_conc";
    process.env.STRIPE_PRICE_GROWTH = "price_growth_conc";
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await prisma.processedWebhook.deleteMany({ where: { id: webhookId } });
  });

  it("H2: parallel plan changes update existing subscription and never create a second one", async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ id: "sub_concurrent_1", status: "active" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        createStripeCheckoutSession({
          tenantId: "t_conc",
          publishableKey: "pk_conc",
          planTier: "GROWTH",
          successUrl: "https://localhost:8443/app/billing?ok=1",
          cancelUrl: "https://localhost:8443/app/billing",
          existingSubscriptionId: "sub_concurrent_1",
        }),
      ),
    );

    expect(results.every((r) => r.sessionId === "sub_concurrent_1")).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(5);
    for (const call of fetchMock.mock.calls) {
      expect(String(call[0])).toContain("/v1/subscriptions/sub_concurrent_1");
      expect(String(call[0])).not.toContain("/v1/checkout/sessions");
    }
  });

  it("H6: parallel retries before success are allowed; parallel markWebhookProcessed deduplicates cleanly", async () => {
    const makeReq = () =>
      new Request("https://localhost:8443/webhooks/app/uninstalled", {
        method: "POST",
        headers: { "x-shopify-webhook-id": webhookId },
      });

    // Before success, parallel checks all return false (no failed webhook lost)
    const before = await Promise.all(
      Array.from({ length: 5 }, () =>
        isDuplicateWebhook(makeReq(), "APP_UNINSTALLED", "conc.myshopify.com"),
      ),
    );
    expect(before.every((v) => v === false)).toBe(true);

    // Parallel markWebhookProcessed calls should not throw on P2002
    await Promise.all(
      Array.from({ length: 5 }, () =>
        markWebhookProcessed(makeReq(), "APP_UNINSTALLED", "conc.myshopify.com"),
      ),
    );

    // After success, parallel checks all return true (no webhook handled twice)
    const after = await Promise.all(
      Array.from({ length: 5 }, () =>
        isDuplicateWebhook(makeReq(), "APP_UNINSTALLED", "conc.myshopify.com"),
      ),
    );
    expect(after.every((v) => v === true)).toBe(true);
  });
});
