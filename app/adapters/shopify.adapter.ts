import prisma from "../db.server";
import { syncShopAndCatalog } from "../services/sync.server";
import { normalizeProductGid, stripHtml } from "../utils/sanitize.server";
import type {
  AdapterContext,
  CartCheckoutResult,
  CartLineInput,
  CatalogSyncResult,
  CommerceAdapter,
  NormalizedProduct,
  VariantAvailabilityResult,
} from "./commerce.types";

interface ShopifyAdminClient {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
}

export class ShopifyAdapter implements CommerceAdapter {
  readonly platform = "SHOPIFY" as const;

  async syncCatalog(ctx: AdapterContext): Promise<CatalogSyncResult> {
    const admin = ctx.credentials?.admin as ShopifyAdminClient | undefined;
    if (!admin) {
      throw new Error("ShopifyAdapter.syncCatalog requires credentials.admin");
    }
    const result = await syncShopAndCatalog(admin, ctx.externalStoreId);
    return {
      syncedCount: result.syncedCount,
      allPagesSucceeded: result.allPagesSucceeded,
      supportEmail: result.supportEmail,
    };
  }

  parseProductWebhook(
    payload: Record<string, unknown>,
  ): NormalizedProduct | null {
    const rawId =
      (payload.admin_graphql_api_id as string | undefined) ||
      (payload.id as string | number | undefined);
    if (!rawId) return null;

    const rawVariants = Array.isArray(payload.variants)
      ? (payload.variants as Array<{
          id?: string | number;
          admin_graphql_api_id?: string;
          title?: string;
          price?: string;
          inventory_quantity?: number;
        }>)
      : [];

    return {
      externalProductId: normalizeProductGid(rawId),
      title: (payload.title as string | undefined) || "Product",
      descriptionText: stripHtml(
        (payload.body_html as string | undefined) || "",
        3500,
      ),
      variants: rawVariants.map((v) => ({
        id:
          v.admin_graphql_api_id ||
          (v.id ? `gid://shopify/ProductVariant/${v.id}` : ""),
        title: v.title || "Default",
        price: v.price || "0.00",
        availableForSale:
          typeof v.inventory_quantity === "number"
            ? v.inventory_quantity > 0
            : true,
      })),
      tags: typeof payload.tags === "string" ? payload.tags : null,
      metafieldsSummary: null,
    };
  }

  async checkVariantAvailability(
    ctx: AdapterContext,
    externalProductId: string,
    externalVariantId: string,
  ): Promise<VariantAvailabilityResult> {
    const shop = await prisma.shop.findUnique({
      where: { shopDomain: ctx.externalStoreId },
      select: { id: true },
    });
    if (!shop) {
      return { found: false, availableForSale: false, price: null, title: null };
    }

    const product = await prisma.productContext.findUnique({
      where: {
        shopId_shopifyProductId: {
          shopId: shop.id,
          shopifyProductId: normalizeProductGid(externalProductId),
        },
      },
      select: { variantsJson: true },
    });
    if (!product?.variantsJson) {
      return { found: false, availableForSale: false, price: null, title: null };
    }

    const targetDigits = externalVariantId.replace(/\D/g, "");
    const variants = JSON.parse(product.variantsJson) as Array<{
      id: string;
      title: string;
      price: string;
      availableForSale: boolean;
    }>;
    const match = variants.find(
      (v) => v.id.replace(/\D/g, "") === targetDigits,
    );
    if (!match) {
      return { found: false, availableForSale: false, price: null, title: null };
    }

    return {
      found: true,
      availableForSale: match.availableForSale,
      price: match.price,
      title: match.title,
    };
  }

  async createCartLink(
    ctx: AdapterContext,
    lines: CartLineInput[],
  ): Promise<CartCheckoutResult> {
    const baseUrl = ctx.storeUrl.replace(/\/$/, "");
    const pairs = lines
      .map((l) => `${l.externalVariantId.replace(/\D/g, "")}:${Math.max(1, l.quantity)}`)
      .filter((p) => !p.startsWith(":"));
    return {
      checkoutUrl: `${baseUrl}/cart/${pairs.join(",")}`,
      itemCount: lines.reduce((sum, l) => sum + Math.max(1, l.quantity), 0),
    };
  }
}
