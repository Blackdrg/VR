import prisma from "../db.server";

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
    // Fail open on unexpected DB errors so legitimate webhooks aren't dropped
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
      },
    });
  } catch (err: unknown) {
    const code =
      typeof err === "object" && err !== null && "code" in err
        ? (err as { code?: string }).code
        : undefined;
    if (code !== "P2002") {
      // Ignore duplicate key races; swallow unexpected errors after handler success
    }
  }
}
