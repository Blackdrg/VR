import crypto from "node:crypto";
import type { ActionFunctionArgs } from "react-router";
import { getCommerceAdapter } from "../adapters/registry";
import prisma from "../db.server";
import { invalidateProductCache } from "../services/cache.server";

function verifyBcSecret(headerSecret: string | null, expectedSecret: string): boolean {
  if (!headerSecret || !expectedSecret) return false;
  const a = Buffer.from(headerSecret, "utf8");
  const b = Buffer.from(expectedSecret, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Inbound BigCommerce webhook (POST /webhooks/bigcommerce?storeId=<storeHash>).
 * Supports store/product/updated, store/product/deleted, and store/order/created.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const url = new URL(request.url);
  const externalStoreId = url.searchParams.get("storeId")?.trim() || "";
  if (!externalStoreId) {
    return new Response("Missing storeId", { status: 400 });
  }

  const connection = await prisma.storeConnection.findUnique({
    where: {
      platform_externalStoreId: {
        platform: "BIGCOMMERCE",
        externalStoreId,
      },
    },
    include: { tenant: { include: { shop: true } } },
  });

  if (!connection?.webhookSecret || !connection.tenant.shop) {
    return new Response("Store connection not found", { status: 404 });
  }

  const providedSecret = request.headers.get("x-bc-webhook-secret");
  if (!verifyBcSecret(providedSecret, connection.webhookSecret)) {
    return new Response("Invalid webhook secret", { status: 401 });
  }

  let payload: Record<string, unknown>;
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  const shopId = connection.tenant.shop.id;
  const scope = String(payload.scope || "").toLowerCase();
  const data = (payload.data ?? payload) as Record<string, unknown>;

  if (scope === "store/order/created") {
    const orderId = String(data.id ?? "");
    const lineProducts = Array.isArray(data.products)
      ? (data.products as Array<{ product_id?: string | number }>)
      : [];
    const productIds = lineProducts
      .map((p) => String(p.product_id ?? "").trim())
      .filter(Boolean);

    if (orderId && productIds.length > 0) {
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const asked = await prisma.questionLog.findMany({
        where: {
          shopId,
          shopifyProductId: { in: productIds },
          createdAt: { gte: since },
        },
        select: { shopifyProductId: true },
        distinct: ["shopifyProductId"],
      });
      if (asked.length > 0) {
        const totalPrice = Number(data.total_inc_tax ?? data.subtotal_inc_tax ?? 0) || 0;
        const currencyCode = String(data.currency_code ?? "USD");
        await prisma.orderAttribution.upsert({
          where: { shopId_externalOrderId: { shopId, externalOrderId: orderId } },
          update: {
            totalPrice,
            currencyCode,
            attributedProductIds: JSON.stringify(asked.map((a) => a.shopifyProductId)),
          },
          create: {
            shopId,
            externalOrderId: orderId,
            orderNumber: orderId,
            totalPrice,
            currencyCode,
            channel: "WEB",
            attributedProductIds: JSON.stringify(asked.map((a) => a.shopifyProductId)),
          },
        });
      }
    }

    return new Response(JSON.stringify({ ok: true, scope }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (scope === "store/product/deleted") {
    const productId = String(data.id ?? "").trim();
    if (productId) {
      await prisma.productContext.deleteMany({
        where: { shopId, shopifyProductId: productId },
      });
      await invalidateProductCache(shopId, productId);
    }
    return new Response(JSON.stringify({ ok: true, deleted: Boolean(productId) }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  const adapter = getCommerceAdapter("BIGCOMMERCE");
  const normalized = adapter.parseProductWebhook(payload);
  if (!normalized) {
    return new Response(JSON.stringify({ ok: true, skipped: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  const variantsSummary = normalized.variants
    .map((v) => `${v.title}: ${v.price} (${v.availableForSale ? "In stock" : "Out of stock"})`)
    .join(" | ");

  await prisma.productContext.upsert({
    where: {
      shopId_shopifyProductId: {
        shopId,
        shopifyProductId: normalized.externalProductId,
      },
    },
    update: {
      title: normalized.title,
      descriptionText: normalized.descriptionText,
      variantsSummary,
      variantsJson: JSON.stringify(normalized.variants),
      tags: normalized.tags,
    },
    create: {
      shopId,
      shopifyProductId: normalized.externalProductId,
      title: normalized.title,
      descriptionText: normalized.descriptionText,
      variantsSummary,
      variantsJson: JSON.stringify(normalized.variants),
      tags: normalized.tags,
    },
  });

  await invalidateProductCache(shopId, normalized.externalProductId);

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};
