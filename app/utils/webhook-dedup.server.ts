import prisma from "../db.server";

export type WebhookClaimResult =
  | { action: "claimed" }
  | { action: "duplicate" }
  | { action: "in_flight" };

const STALE_PROCESSING_MS = 5 * 60 * 1000;

/**
 * Atomically claims an incoming webhook (`X-Shopify-Webhook-Id`) BEFORE processing.
 * - "claimed": this delivery owns processing (status='processing').
 * - "in_flight": another worker is currently processing it (caller should return 503 Retry-After).
 * - "duplicate": already completed ('done').
 * Allows retry after 'failed' or stale 'processing' (>5m crash recovery).
 */
export async function claimWebhook(
  request: Request,
  topic: string,
  shopDomain: string,
): Promise<WebhookClaimResult> {
  const webhookId = request.headers.get("x-shopify-webhook-id")?.trim();
  if (!webhookId) {
    return { action: "claimed" };
  }

  try {
    await prisma.processedWebhook.create({
      data: {
        id: webhookId,
        topic,
        shopDomain,
        status: "processing",
      },
    });
    return { action: "claimed" };
  } catch (err: unknown) {
    const code =
      typeof err === "object" && err !== null && "code" in err
        ? (err as { code?: string }).code
        : undefined;
    if (code !== "P2002") {
      // Fail open on unexpected DB errors
      return { action: "claimed" };
    }

    const existing = await prisma.processedWebhook.findUnique({
      where: { id: webhookId },
      select: { status: true, updatedAt: true },
    });
    if (!existing) {
      return { action: "claimed" };
    }
    if (existing.status === "done") {
      return { action: "duplicate" };
    }

    const isStale =
      existing.status === "processing" &&
      Date.now() - existing.updatedAt.getTime() > STALE_PROCESSING_MS;
    if (existing.status === "failed" || isStale) {
      const reclaimed = await prisma.processedWebhook.updateMany({
        where: {
          id: webhookId,
          status: existing.status,
          updatedAt: existing.updatedAt,
        },
        data: { status: "processing", updatedAt: new Date() },
      });
      return reclaimed.count === 1
        ? { action: "claimed" }
        : { action: "in_flight" };
    }

    return { action: "in_flight" };
  }
}

export async function completeWebhookClaim(
  request: Request,
  status: "done" | "failed",
): Promise<void> {
  const webhookId = request.headers.get("x-shopify-webhook-id")?.trim();
  if (!webhookId) return;
  await prisma.processedWebhook
    .updateMany({
      where: { id: webhookId },
      data: { status, updatedAt: new Date() },
    })
    .catch(() => {});
}

/**
 * Atomically claims a webhook, runs `handler` once, and marks it `done` or `failed`.
 * Returns 200 on duplicate and 503 Retry-After: 5 while another worker is in-flight.
 */
export async function withWebhookClaim(
  request: Request,
  topic: string,
  shopDomain: string,
  handler: () => Promise<Response>,
): Promise<Response> {
  const claim = await claimWebhook(request, topic, shopDomain);
  if (claim.action === "duplicate") {
    return new Response(null, { status: 200 });
  }
  if (claim.action === "in_flight") {
    return new Response("Webhook in progress", {
      status: 503,
      headers: { "Retry-After": "5" },
    });
  }
  try {
    const res = await handler();
    await completeWebhookClaim(request, "done");
    return res;
  } catch (err) {
    await completeWebhookClaim(request, "failed");
    throw err;
  }
}
