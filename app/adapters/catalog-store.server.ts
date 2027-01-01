import prisma from "../db.server";
import { invalidateProductCache } from "../services/cache.server";
import type {
  NormalizedProduct,
  VariantAvailabilityResult,
} from "./commerce.types";

/**
 * Persists normalized products from non-Shopify adapters (WooCommerce,
 * BigCommerce, Custom JSON Feed) into `ProductContext` for grounded Q&A.
 */
export async function upsertNormalizedProducts(
  externalStoreId: string,
  products: NormalizedProduct[],
): Promise<number> {
  if (!products.length) return 0;

  const shop = await prisma.shop.findUnique({
    where: { shopDomain: externalStoreId },
    select: { id: true },
  });
  if (!shop) return 0;

  let persisted = 0;
  for (const product of products) {
    const variantsSummary = product.variants
      .map(
        (v) =>
          `${v.title}: ${v.price} (${v.availableForSale ? "In stock" : "Out of stock"})`,
      )
      .join(" | ")
      .slice(0, 1500);

    const existing = await prisma.productContext.findUnique({
      where: {
        shopId_shopifyProductId: {
          shopId: shop.id,
          shopifyProductId: product.externalProductId,
        },
      },
      select: {
        title: true,
        descriptionText: true,
        variantsSummary: true,
        variantsJson: true,
        tags: true,
        metafieldsSummary: true,
      },
    });

    const variantsJson = JSON.stringify(product.variants);
    const hasChanged =
      !existing ||
      existing.title !== product.title ||
      (existing.descriptionText ?? null) !== (product.descriptionText ?? null) ||
      (existing.variantsSummary ?? null) !== (variantsSummary ?? null) ||
      (existing.variantsJson ?? null) !== variantsJson ||
      (existing.tags ?? null) !== (product.tags ?? null) ||
      (existing.metafieldsSummary ?? null) !== (product.metafieldsSummary ?? null);

    await prisma.productContext.upsert({
      where: {
        shopId_shopifyProductId: {
          shopId: shop.id,
          shopifyProductId: product.externalProductId,
        },
      },
      update: {
        title: product.title,
        descriptionText: product.descriptionText,
        variantsSummary,
        variantsJson,
        tags: product.tags,
        metafieldsSummary: product.metafieldsSummary,
      },
      create: {
        shopId: shop.id,
        shopifyProductId: product.externalProductId,
        title: product.title,
        descriptionText: product.descriptionText,
        variantsSummary,
        variantsJson,
        tags: product.tags,
        metafieldsSummary: product.metafieldsSummary,
      },
    });

    if (hasChanged) {
      await invalidateProductCache(shop.id, product.externalProductId);
    }
    persisted += 1;
  }

  await prisma.shop.update({
    where: { id: shop.id },
    data: { lastSyncedAt: new Date(), syncStatus: "IDLE" },
  });

  return persisted;
}

/**
 * Looks up variant stock and price from `ProductContext.variantsJson`.
 */
export async function lookupVariantInDb(
  externalStoreId: string,
  externalProductId: string,
  externalVariantId: string,
): Promise<VariantAvailabilityResult> {
  const shop = await prisma.shop.findUnique({
    where: { shopDomain: externalStoreId },
    select: { id: true },
  });
  if (!shop) {
    return { found: false, availableForSale: false, price: null, title: null };
  }

  const product = await prisma.productContext.findUnique({
    where: {
      shopId_shopifyProductId: {
        shopId: shop.id,
        shopifyProductId: externalProductId,
      },
    },
    select: { variantsJson: true },
  });
  if (!product?.variantsJson) {
    return { found: false, availableForSale: false, price: null, title: null };
  }

  try {
    const variants = JSON.parse(product.variantsJson) as Array<{
      id?: string;
      title?: string;
      price?: string;
      availableForSale?: boolean;
    }>;
    const match = variants.find(
      (v) =>
        String(v.id || "") === externalVariantId ||
        String(v.id || "").replace(/\D/g, "") ===
          externalVariantId.replace(/\D/g, ""),
    );
    if (!match) {
      return { found: false, availableForSale: false, price: null, title: null };
    }
    return {
      found: true,
      availableForSale: Boolean(match.availableForSale),
      price: match.price ?? null,
      title: match.title ?? null,
    };
  } catch {
    return { found: false, availableForSale: false, price: null, title: null };
  }
}
