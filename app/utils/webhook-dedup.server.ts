import prisma from "../db.server";

/**
 * Deduplicates incoming Shopify webhooks using the `X-Shopify-Webhook-Id` header.
 * Returns true if this webhook ID was already processed, false otherwise.
 */
export async function isDuplicateWebhook(
  request: Request,
  topic: string,
  shopDomain: string,
): Promise<boolean> {
  const webhookId = request.headers.get("x-shopify-webhook-id")?.trim();
  if (!webhookId) {
    return false;
  }

  try {
    await prisma.processedWebhook.create({
      data: {
        id: webhookId,
        topic,
        shopDomain,
      },
    });
    return false;
  } catch (err: unknown) {
    const code =
      typeof err === "object" && err !== null && "code" in err
        ? (err as { code?: string }).code
        : undefined;
    if (code === "P2002") {
      return true;
    }
    // Fail open on unexpected DB errors so legitimate webhooks aren't dropped
    return false;
  }
}
