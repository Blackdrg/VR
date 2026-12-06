import crypto from "node:crypto";
import type { ActionFunctionArgs } from "react-router";
import { getCommerceAdapter } from "../adapters/registry";
import prisma from "../db.server";
import { invalidateProductCache } from "../services/cache.server";

function verifyWooSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
): boolean {
  if (!secret || !signatureHeader) return false;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(rawBody, "utf8")
    .digest("base64");
  const a = Buffer.from(signatureHeader, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Inbound WooCommerce product webhook (POST /webhooks/woocommerce?storeId=<externalStoreId>).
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
        platform: "WOOCOMMERCE",
        externalStoreId,
      },
    },
    include: { tenant: { include: { shop: true } } },
  });

  if (!connection?.webhookSecret || !connection.tenant.shop) {
    return new Response("Store connection not found", { status: 404 });
  }

  const rawBody = await request.text();
  const sig = request.headers.get("x-wc-webhook-signature");
  if (!verifyWooSignature(rawBody, sig, connection.webhookSecret)) {
    return new Response("Invalid signature", { status: 401 });
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  const adapter = getCommerceAdapter("WOOCOMMERCE");
  const normalized = adapter.parseProductWebhook(payload);
  if (!normalized) {
    return new Response(JSON.stringify({ ok: true, skipped: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  const shopId = connection.tenant.shop.id;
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
