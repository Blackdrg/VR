import prisma from "../db.server";
import { safeFetchPublicUrl } from "../services/pdp-auditor.server";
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

export const SHOPIFY_STOREFRONT_API_VERSION = "2026-10";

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
    const items = lines
      .map((l) => ({
        id: Number(l.externalVariantId.replace(/\D/g, "")),
        quantity: Math.max(1, l.quantity),
      }))
      .filter((item) => Number.isFinite(item.id) && item.id > 0);
    const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);

    // Optional Storefront API cartCreate when a Storefront access token is available
    const storefrontToken =
      typeof ctx.credentials?.storefrontAccessToken === "string"
        ? ctx.credentials.storefrontAccessToken
        : null;
    if (storefrontToken && items.length > 0) {
      try {
        const res = await safeFetchPublicUrl(
          new URL(`${baseUrl}/api/${SHOPIFY_STOREFRONT_API_VERSION}/graphql.json`),
          {
            "Content-Type": "application/json",
            "X-Shopify-Storefront-Access-Token": storefrontToken,
          },
          10_000,
          {
            httpsOnly: true,
            method: "POST",
            body: JSON.stringify({
              query: `mutation cartCreate($input: CartInput!) {
                cartCreate(input: $input) {
                  cart { checkoutUrl }
                }
              }`,
              variables: {
                input: {
                  lines: items.map((i) => ({
                    merchandiseId: `gid://shopify/ProductVariant/${i.id}`,
                    quantity: i.quantity,
                  })),
                },
              },
            }),
          },);
        if (res.ok) {
          const data = (await res.json()) as {
            data?: { cartCreate?: { cart?: { checkoutUrl?: string } } };
          };
          const sfCheckoutUrl = data.data?.cartCreate?.cart?.checkoutUrl;
          if (sfCheckoutUrl) {
            return {
              checkoutUrl: sfCheckoutUrl,
              itemCount,
              ajaxAdd: { endpoint: "/cart/add.js", items },
            };
          }
        }
      } catch {
        // Fall through to non-destructive /cart/add URL
      }
    }

    // Use /cart/add rather than /cart/{variantId}:{qty} permalink so existing cart items are preserved.
    let checkoutUrl = `${baseUrl}/cart`;
    if (items.length === 1) {
      checkoutUrl = `${baseUrl}/cart/add?id=${items[0].id}&quantity=${items[0].quantity}`;
    } else if (items.length > 1) {
      const qs = items
        .map((i) => `items[][id]=${i.id}&items[][quantity]=${i.quantity}`)
        .join("&");
      checkoutUrl = `${baseUrl}/cart/add?${qs}`;
    }

    return {
      checkoutUrl,
      itemCount,
      ajaxAdd: { endpoint: "/cart/add.js", items },
    };
  }
}
