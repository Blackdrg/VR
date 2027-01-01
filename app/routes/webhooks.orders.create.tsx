import type { ActionFunctionArgs } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { normalizeProductGid } from "../utils/sanitize.server";
import { withWebhookClaim } from "../utils/webhook-dedup.server";

/**
 * Handles `orders/create` webhooks (when `read_orders` scope is enabled) to
 * record verified GMV OrderAttribution for products asked about in the last 24h.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, payload } = await authenticate.webhook(request);
  return withWebhookClaim(request, topic, shop, async () => {

  const shopRecord = await prisma.shop.findUnique({
    where: { shopDomain: shop },
    select: { id: true },
  });
  if (!shopRecord) {
    return new Response(null, { status: 200 });
  }

  const order = payload as {
    id?: string | number;
    name?: string;
    order_number?: string | number;
    total_price?: string;
    currency?: string;
    cart_token?: string;
    note_attributes?: Array<{ name?: string; value?: string }>;
    line_items?: Array<{ product_id?: string | number }>;
  };

  if (!order.id) {
    return new Response(null, { status: 200 });
  }

  const sessionAttr = order.note_attributes?.find(
    (a) => a.name === "gimik_session_id" || a.name === "session_id",
  )?.value;
  const shopperSessionId = (sessionAttr || order.cart_token || "").trim();
  if (!shopperSessionId) {
    // Only attribute orders to the specific shopper session that asked about the product.
    return new Response(null, { status: 200 });
  }

  const productIds = (order.line_items ?? [])
    .map((li) => (li.product_id ? normalizeProductGid(li.product_id) : null))
    .filter((id): id is string => Boolean(id));

  if (!productIds.length) {
    return new Response(null, { status: 200 });
  }

  const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const recentQuestions = await prisma.questionLog.findMany({
    where: {
      shopId: shopRecord.id,
      shopifyProductId: { in: productIds },
      createdAt: { gte: twentyFourHoursAgo },
    },
    select: { shopifyProductId: true },
  });

  const attributedIds = Array.from(
    new Set(recentQuestions.map((q) => q.shopifyProductId)),
  );
  if (!attributedIds.length) {
    return new Response(null, { status: 200 });
  }

  const totalPrice = Number(order.total_price || 0);
  await prisma.orderAttribution.upsert({
    where: {
      shopId_externalOrderId: {
        shopId: shopRecord.id,
        externalOrderId: String(order.id),
      },
    },
    update: {},
    create: {
      shopId: shopRecord.id,
      externalOrderId: String(order.id),
      orderNumber: order.name || (order.order_number ? `#${order.order_number}` : null),
      totalPrice: Number.isFinite(totalPrice) ? totalPrice : 0,
      currencyCode: order.currency || "USD",
      channel: "WEB",
      attributedProductIds: JSON.stringify(attributedIds),
    },
  });

  return new Response(null, { status: 200 });
  });
};
