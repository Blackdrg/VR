import { safeFetchPublicUrl } from "../services/pdp-auditor.server";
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
  VariantAvailabilityResult,
} from "./commerce.types";

/**
 * WooCommerce REST API v3 + Cart URL adapter.
 * Expects credentials: { consumerKey, consumerSecret } for catalog sync.
 */
export class WooCommerceAdapter implements CommerceAdapter {
  readonly platform = "WOOCOMMERCE" as const;

  async syncCatalog(ctx: AdapterContext): Promise<CatalogSyncResult> {
    const consumerKey = String(ctx.credentials?.consumerKey || "");
    const consumerSecret = String(ctx.credentials?.consumerSecret || "");
    if (!consumerKey || !consumerSecret) {
      throw new Error(
        "WooCommerceAdapter.syncCatalog requires consumerKey and consumerSecret",
      );
    }

    const baseUrl = ctx.storeUrl.replace(/\/$/, "");
    const auth = Buffer.from(`${consumerKey}:${consumerSecret}`).toString(
      "base64",
    );
    let page = 1;
    let syncedCount = 0;
    let hasMore = true;

    while (hasMore) {
      const res = await safeFetchPublicUrl(
        new URL(`${baseUrl}/wp-json/wc/v3/products?per_page=50&page=${page}`),
        { Authorization: `Basic ${auth}` },
        10_000,
        { httpsOnly: true },
      );
      if (!res.ok) {
        return { syncedCount, allPagesSucceeded: false, supportEmail: null };
      }
      const items = (await res.json()) as Array<Record<string, unknown>>;
      if (!Array.isArray(items) || items.length === 0) break;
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
    const rawId = payload.id;
    if (!rawId) return null;

    const tags = Array.isArray(payload.tags)
      ? (payload.tags as Array<{ name?: string }>)
          .map((t) => t.name)
          .filter(Boolean)
          .join(", ")
      : null;

    const variants = [
      {
        id: String(rawId),
        title: "Default",
        price: String(payload.price || "0.00"),
        availableForSale: payload.stock_status !== "outofstock",
      },
    ];

    return {
      externalProductId: String(rawId),
      title: String(payload.name || "Product"),
      descriptionText: stripHtml(
        String(payload.description || payload.short_description || ""),
        3500,
      ),
      variants,
      tags: tags || null,
      metafieldsSummary: null,
    };
  }

  async checkVariantAvailability(
    ctx: AdapterContext,
    externalProductId: string,
    externalVariantId: string,
  ): Promise<VariantAvailabilityResult> {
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
      ? `${baseUrl}/?add-to-cart=${encodeURIComponent(first.externalVariantId)}&quantity=${Math.max(1, first.quantity)}`
      : `${baseUrl}/cart/`;
    return {
      checkoutUrl,
      itemCount: lines.reduce((sum, l) => sum + Math.max(1, l.quantity), 0),
    };
  }
}
