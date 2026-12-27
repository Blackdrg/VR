import { afterAll, describe, expect, it, vi } from "vitest";
import prisma from "../../db.server";
import { withWebhookClaim } from "../webhook-dedup.server";

describe("H6: withWebhookClaim runs handler once across 5 parallel requests", () => {
  const webhookId = `wh-h6-route-${Date.now()}`;

  afterAll(async () => {
    await prisma.processedWebhook.deleteMany({ where: { id: webhookId } });
  });

  it("runs handler exactly once for 5 parallel requests and returns 503 for in-flight duplicates", async () => {
    const handler = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 50));
      return new Response("ok", { status: 200 });
    });

    const responses = await Promise.all(
      Array.from({ length: 5 }, () => {
        const req = new Request("https://localhost:8443/webhooks/products/delete", {
          method: "POST",
          headers: { "x-shopify-webhook-id": webhookId },
        });
        return withWebhookClaim(req, "PRODUCTS_DELETE", "test.myshopify.com", handler);
      }),
    );

    expect(handler).toHaveBeenCalledTimes(1);
    const okResponses = responses.filter((r) => r.status === 200);
    const retryResponses = responses.filter((r) => r.status === 503);
    expect(okResponses.length).toBeGreaterThanOrEqual(1);
    expect(okResponses.length + retryResponses.length).toBe(5);
  }, 15_000);
});
