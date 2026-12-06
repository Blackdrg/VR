import { stripHtml } from "../utils/sanitize.server";
import {
  lookupVariantInDb,
  upsertNormalizedProducts,
} from "./catalog-store.server";
import type {
  AdapterContext,
  CartCheckoutResult,
  CartLineInput,
  CatalogSyncResult,
  CommerceAdapter,
  NormalizedProduct,
} from "./commerce.types";

/**
 * BigCommerce Catalog API v3 adapter.
 * Expects credentials: { storeHash, accessToken }.
 */
export class BigCommerceAdapter implements CommerceAdapter {
  readonly platform = "BIGCOMMERCE" as const;

  async syncCatalog(ctx: AdapterContext): Promise<CatalogSyncResult> {
    const storeHash = String(ctx.credentials?.storeHash || ctx.externalStoreId);
    const accessToken = String(ctx.credentials?.accessToken || "");
    if (!storeHash || !accessToken) {
      throw new Error(
        "BigCommerceAdapter.syncCatalog requires storeHash and accessToken",
      );
    }

    let page = 1;
    let syncedCount = 0;
    let hasMore = true;

    while (hasMore) {
      const res = await fetch(
        `https://api.bigcommerce.com/stores/${encodeURIComponent(storeHash)}/v3/catalog/products?limit=50&page=${page}`,
        {
          headers: {
            "X-Auth-Token": accessToken,
            Accept: "application/json",
          },
        },
      );
      if (!res.ok) {
        return { syncedCount, allPagesSucceeded: false, supportEmail: null };
      }
      const json = (await res.json()) as { data?: Array<Record<string, unknown>> };
      const items = Array.isArray(json.data) ? json.data : [];
      if (items.length === 0) break;
      const normalized = items
        .map((item) => this.parseProductWebhook(item))
        .filter((p): p is NormalizedProduct => p !== null);
      await upsertNormalizedProducts(ctx.externalStoreId, normalized);
      syncedCount += normalized.length;
      if (items.length < 50) {
        hasMore = false;
      } else {
        page += 1;
      }
    }

    return { syncedCount, allPagesSucceeded: true, supportEmail: null };
  }

  parseProductWebhook(
    payload: Record<string, unknown>,
  ): NormalizedProduct | null {
    const data = (payload.data as Record<string, unknown> | undefined) ?? payload;
    const id = data.id;
    if (!id) return null;

    return {
      externalProductId: String(id),
      title: String(data.name || "Product"),
      descriptionText: stripHtml(String(data.description || ""), 3500),
      variants: [
        {
          id: String(id),
          title: "Default",
          price: String(data.price || "0.00"),
          availableForSale: data.availability !== "disabled",
        },
      ],
      tags: null,
      metafieldsSummary: null,
    };
  }

  async checkVariantAvailability(
    ctx: AdapterContext,
    externalProductId: string,
    externalVariantId: string,
  ) {
    return lookupVariantInDb(
      ctx.externalStoreId,
      externalProductId,
      externalVariantId,
    );
  }

  async createCartLink(
    ctx: AdapterContext,
    lines: CartLineInput[],
  ): Promise<CartCheckoutResult> {
    const baseUrl = ctx.storeUrl.replace(/\/$/, "");
    const first = lines[0];
    const checkoutUrl = first
      ? `${baseUrl}/cart.php?action=add&product_id=${encodeURIComponent(first.externalVariantId)}&qty=${Math.max(1, first.quantity)}`
      : `${baseUrl}/cart.php`;
    return {
      checkoutUrl,
      itemCount: lines.reduce((sum, l) => sum + Math.max(1, l.quantity), 0),
    };
  }
}
