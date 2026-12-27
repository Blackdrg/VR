import { afterAll, describe, expect, it } from "vitest";
import prisma from "../../db.server";
import { claimWebhook, completeWebhookClaim } from "../webhook-dedup.server";

describe("H6: atomic webhook claim (processing / done / failed + crash recovery)", () => {
  const webhookId = `wh-claim-${Date.now()}`;
  const staleId = `wh-stale-${Date.now()}`;

  afterAll(async () => {
    await prisma.processedWebhook.deleteMany({
      where: { id: { in: [webhookId, staleId] } },
    });
  });

  it("allows only 1 of 5 parallel deliveries to claim, retries after failed, and deduplicates after done", async () => {
    const makeReq = (id = webhookId) =>
      new Request("https://localhost:8443/webhooks/app/uninstalled", {
        method: "POST",
        headers: { "x-shopify-webhook-id": id },
      });

    const claims = await Promise.all(
      Array.from({ length: 5 }, () =>
        claimWebhook(makeReq(), "APP_UNINSTALLED", "claim.myshopify.com"),
      ),
    );
    const claimedCount = claims.filter((c) => c.action === "claimed").length;
    const inFlightCount = claims.filter((c) => c.action === "in_flight").length;
    expect(claimedCount).toBe(1);
    expect(inFlightCount).toBe(4);

    // Mark failed -> retry must be allowed
    await completeWebhookClaim(makeReq(), "failed");
    const retry = await claimWebhook(makeReq(), "APP_UNINSTALLED", "claim.myshopify.com");
    expect(retry.action).toBe("claimed");

    // Mark done -> duplicate
    await completeWebhookClaim(makeReq(), "done");
    const dup = await claimWebhook(makeReq(), "APP_UNINSTALLED", "claim.myshopify.com");
    expect(dup.action).toBe("duplicate");
  }, 15_000);

  it("recovers stale processing claims left by a crash", async () => {
    await prisma.processedWebhook.create({
      data: {
        id: staleId,
        topic: "APP_UNINSTALLED",
        shopDomain: "stale.myshopify.com",
        status: "processing",
        updatedAt: new Date(Date.now() - 10 * 60 * 1000),
      },
    });

    const req = new Request("https://localhost:8443/webhooks/app/uninstalled", {
      method: "POST",
      headers: { "x-shopify-webhook-id": staleId },
    });
    const recovered = await claimWebhook(req, "APP_UNINSTALLED", "stale.myshopify.com");
    expect(recovered.action).toBe("claimed");
  });
});
