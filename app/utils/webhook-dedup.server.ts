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
 * Checks whether an incoming Shopify webhook (`X-Shopify-Webhook-Id`) was already processed.
 * Does NOT mark the webhook as processed; call `markWebhookProcessed` after success.
 */
export async function isDuplicateWebhook(
  request: Request,
  _topic: string,
  _shopDomain: string,
): Promise<boolean> {
  void _topic;
  void _shopDomain;
  const webhookId = request.headers.get("x-shopify-webhook-id")?.trim();
  if (!webhookId) {
    return false;
  }

  try {
    const existing = await prisma.processedWebhook.findUnique({
      where: { id: webhookId },
      select: { id: true },
    });
    return Boolean(existing);
  } catch {
    return false;
  }
}

/**
 * Marks a webhook ID as processed after the handler succeeds.
 */
export async function markWebhookProcessed(
  request: Request,
  topic: string,
  shopDomain: string,
): Promise<void> {
  const webhookId = request.headers.get("x-shopify-webhook-id")?.trim();
  if (!webhookId) {
    return;
  }

  try {
    await prisma.processedWebhook.create({
      data: {
        id: webhookId,
        topic,
        shopDomain,
        status: "done",
      },
    });
  } catch (err: unknown) {
    const code =
      typeof err === "object" && err !== null && "code" in err
        ? (err as { code?: string }).code
        : undefined;
    if (code !== "P2002") {
      // Ignore duplicate key races
    }
  }
}
