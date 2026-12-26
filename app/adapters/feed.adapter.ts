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
 * Generic JSON Product Feed adapter for headless / custom storefronts.
 * Expects credentials: { feedUrl } returning an array of product objects.
 */
export class FeedAdapter implements CommerceAdapter {
  readonly platform = "CUSTOM_API" as const;

  async syncCatalog(ctx: AdapterContext): Promise<CatalogSyncResult> {
    const feedUrl = String(ctx.credentials?.feedUrl || "");
    if (!feedUrl) {
      throw new Error("FeedAdapter.syncCatalog requires credentials.feedUrl");
    }

    const res = await safeFetchPublicUrl(
      new URL(feedUrl),
      { Accept: "application/json" },
      10_000,
      { httpsOnly: true },
    );
    if (!res.ok) {
      return { syncedCount: 0, allPagesSucceeded: false, supportEmail: null };
    }
    const items = (await res.json()) as Array<Record<string, unknown>>;
    if (!Array.isArray(items)) {
      return { syncedCount: 0, allPagesSucceeded: true, supportEmail: null };
    }
    const normalized = items
      .map((item) => this.parseProductWebhook(item))
      .filter((p): p is NormalizedProduct => p !== null);
    await upsertNormalizedProducts(ctx.externalStoreId, normalized);
    return {
      syncedCount: normalized.length,
      allPagesSucceeded: true,
      supportEmail: null,
    };
  }

  parseProductWebhook(
    payload: Record<string, unknown>,
  ): NormalizedProduct | null {
    const id = payload.id ?? payload.externalProductId;
    if (!id) return null;
    return {
      externalProductId: String(id),
      title: String(payload.title || "Product"),
      descriptionText: stripHtml(String(payload.description || ""), 3500),
      variants: Array.isArray(payload.variants)
        ? (payload.variants as NormalizedProduct["variants"])
        : [],
      tags: typeof payload.tags === "string" ? payload.tags : null,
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
    return {
      checkoutUrl: `${baseUrl}/cart`,
      itemCount: lines.reduce((sum, l) => sum + Math.max(1, l.quantity), 0),
    };
  }
}
