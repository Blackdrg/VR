import { afterAll, describe, expect, it } from "vitest";
import prisma from "../../db.server";
import { isDuplicateWebhook, markWebhookProcessed } from "../webhook-dedup.server";

describe("H6: webhook is only marked processed after success", () => {
  const webhookId = `wh-h6-${Date.now()}`;

  afterAll(async () => {
    await prisma.processedWebhook.deleteMany({ where: { id: webhookId } });
  });

  it("allows retry when handler fails before markWebhookProcessed, then deduplicates after markWebhookProcessed", async () => {
    const req = new Request("https://localhost:8443/webhooks/app/uninstalled", {
      method: "POST",
      headers: { "x-shopify-webhook-id": webhookId },
    });

    // First attempt checks duplicate -> false
    expect(await isDuplicateWebhook(req, "APP_UNINSTALLED", "test.myshopify.com")).toBe(false);

    // Simulate handler failure (markWebhookProcessed not called) -> retry must NOT be skipped
    expect(await isDuplicateWebhook(req, "APP_UNINSTALLED", "test.myshopify.com")).toBe(false);

    // Handler succeeds -> mark processed
    await markWebhookProcessed(req, "APP_UNINSTALLED", "test.myshopify.com");

    // Subsequent duplicate delivery -> true
    expect(await isDuplicateWebhook(req, "APP_UNINSTALLED", "test.myshopify.com")).toBe(true);
  });
});
