import prisma from "../db.server";
import { normalizeProductGid, stripHtml } from "../utils/sanitize.server";
import { ensureShopRecord } from "./billing.server";
import { invalidateProductCache } from "./cache.server";

interface AdminGraphqlClient {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
}

const POLICIES_QUERY = `#graphql
  query ShopPoliciesAndEmail {
    shop {
      email
      contactEmail
      currencyCode
      shippingPolicy {
        body
      }
      refundPolicy {
        body
      }
      privacyPolicy {
        body
      }
    }
  }
`;

const PRODUCTS_PAGE_QUERY = `#graphql
  query ProductsForFaqSync($cursor: String) {
    products(first: 50, after: $cursor) {
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        id
        title
        descriptionHtml
        tags
        variants(first: 20) {
          nodes {
            title
            price
            availableForSale
          }
        }
        metafields(first: 20) {
          nodes {
            namespace
            key
            value
          }
        }
      }
    }
  }
`;

const STORE_PAGES_QUERY = `#graphql
  query StoreFaqAndSizingPages {
    pages(first: 15) {
      nodes {
        handle
        title
        bodySummary
        body
      }
    }
  }
`;

function formatMetafieldsSummary(
  metafields: Array<{ namespace: string; key: string; value: string }>,
): string | null {
  const relevant = metafields
    .filter(
      (m) =>
        m.value &&
        !m.namespace.startsWith("shopify--") &&
        m.value.length <= 400,
    )
    .map((m) => `${m.key.replace(/_/g, " ")}: ${stripHtml(m.value, 300)}`)
    .filter(Boolean);

  if (!relevant.length) return null;
  return relevant.join(" | ").slice(0, 1000);
}

function formatVariantsSummary(
  variants: Array<{ title: string; price: string; availableForSale: boolean }>,
  currencyCode = "USD",
): string {
  if (!variants.length) return "No variant details available.";
  return variants
    .map(
      (v) =>
        `${v.title}: ${currencyCode} ${v.price} (${v.availableForSale ? "In stock" : "Out of stock"})`,
    )
    .join(" | ")
    .slice(0, 1500);
}

/**
 * Pulls shop contact email, legal policies, and paginated products from the
 * Shopify Admin GraphQL API (2026-10) and stores compact plain-text context in DB.
 */
export async function syncShopAndCatalog(
  admin: AdminGraphqlClient,
  shopDomain: string,
) {
  const shop = await ensureShopRecord(shopDomain);

  // 1. Sync policies & support email
  const policyRes = await admin.graphql(POLICIES_QUERY);
  const policyJson = (await policyRes.json()) as {
    data?: {
      shop?: {
        email?: string | null;
        contactEmail?: string | null;
        currencyCode?: string | null;
        shippingPolicy?: { body?: string | null } | null;
        refundPolicy?: { body?: string | null } | null;
        privacyPolicy?: { body?: string | null } | null;
      };
    };
  };

  const shopData = policyJson.data?.shop;
  const currencyCode = shopData?.currencyCode || "USD";
  const supportEmail =
    shopData?.contactEmail || shopData?.email || shop.supportEmail || null;

  await prisma.shop.update({
    where: { id: shop.id },
    data: { supportEmail },
  });

  // Optional store pages sync (requires read_content scope if granted)
  let storePagesContext: string | null = null;
  try {
    const pagesRes = await admin.graphql(STORE_PAGES_QUERY);
    const pagesJson = (await pagesRes.json()) as {
      data?: {
        pages?: {
          nodes?: Array<{
            handle: string;
            title: string;
            bodySummary?: string | null;
            body?: string | null;
          }>;
        };
      };
    };
    const pages = pagesJson.data?.pages?.nodes ?? [];
    const relevant = pages.filter((p) =>
      /faq|size|sizing|shipping|care|warranty|return|fit|guide/i.test(
        `${p.handle} ${p.title}`,
      ),
    );
    const selected = relevant.length ? relevant : pages.slice(0, 3);
    const formatted = selected
      .map((p) => {
        const text = stripHtml(p.body || p.bodySummary || "", 500);
        return text ? `${p.title} (/pages/${p.handle}): ${text}` : "";
      })
      .filter(Boolean)
      .join("\n")
      .slice(0, 1500);
    storePagesContext = formatted || null;
  } catch {
    // read_content scope is optional; skip gracefully if not granted
  }

  await prisma.policyContext.upsert({
    where: { shopId: shop.id },
    update: {
      shippingPolicy: stripHtml(shopData?.shippingPolicy?.body, 4000) || null,
      refundPolicy: stripHtml(shopData?.refundPolicy?.body, 4000) || null,
      privacyPolicy: stripHtml(shopData?.privacyPolicy?.body, 4000) || null,
      ...(storePagesContext !== null ? { storePagesContext } : {}),
    },
    create: {
      shopId: shop.id,
      shippingPolicy: stripHtml(shopData?.shippingPolicy?.body, 4000) || null,
      refundPolicy: stripHtml(shopData?.refundPolicy?.body, 4000) || null,
      privacyPolicy: stripHtml(shopData?.privacyPolicy?.body, 4000) || null,
      storePagesContext,
    },
  });

  // 2. Sync products with cursor pagination
  let cursor: string | null = null;
  let hasNextPage = true;
  let syncedCount = 0;
  const syncedProductIds: string[] = [];

  while (hasNextPage) {
    const prodRes = await admin.graphql(PRODUCTS_PAGE_QUERY, {
      variables: { cursor },
    });
    const prodJson = (await prodRes.json()) as {
      data?: {
        products?: {
          pageInfo: { hasNextPage: boolean; endCursor: string | null };
          nodes: Array<{
            id: string;
            title: string;
            descriptionHtml: string;
            tags: string[];
            variants: {
              nodes: Array<{
                title: string;
                price: string;
                availableForSale: boolean;
              }>;
            };
            metafields?: {
              nodes: Array<{
                namespace: string;
                key: string;
                value: string;
              }>;
            };
          }>;
        };
      };
    };

    const page = prodJson.data?.products;
    if (!page) break;

    for (const product of page.nodes) {
      const gid = normalizeProductGid(product.id);
      syncedProductIds.push(gid);
      const descriptionText = stripHtml(product.descriptionHtml, 3500);
      const variantsSummary = formatVariantsSummary(
        product.variants?.nodes ?? [],
        currencyCode,
      );
      const tags = product.tags?.length ? product.tags.join(", ") : null;
      const metafieldsSummary = formatMetafieldsSummary(
        product.metafields?.nodes ?? [],
      );

      await prisma.productContext.upsert({
        where: {
          shopId_shopifyProductId: {
            shopId: shop.id,
            shopifyProductId: gid,
          },
        },
        update: {
          title: product.title,
          descriptionText,
          variantsSummary,
          tags,
          metafieldsSummary,
        },
        create: {
          shopId: shop.id,
          shopifyProductId: gid,
          title: product.title,
          descriptionText,
          variantsSummary,
          tags,
          metafieldsSummary,
        },
      });
      syncedCount += 1;
    }

    hasNextPage = page.pageInfo.hasNextPage;
    cursor = page.pageInfo.endCursor;
  }

  if (syncedProductIds.length > 0) {
    await prisma.productContext.deleteMany({
      where: {
        shopId: shop.id,
        shopifyProductId: { notIn: syncedProductIds },
      },
    });
  }

  await prisma.shop.update({
    where: { id: shop.id },
    data: { lastSyncedAt: new Date() },
  });

  return { syncedCount, supportEmail };
}

/**
 * Handles `products/update` webhook payloads: updates ProductContext and
 * invalidates non-merchant-edited cached FAQs for the product.
 */
export async function syncProductFromWebhook(
  shopDomain: string,
  payload: Record<string, unknown>,
) {
  const shop = await prisma.shop.findUnique({ where: { shopDomain } });
  if (!shop) return;

  const rawId =
    (payload.admin_graphql_api_id as string | undefined) ||
    (payload.id as string | number | undefined) ||
    ((payload.product as Record<string, unknown> | undefined)?.id as
      | string
      | undefined);

  if (!rawId) return;

  const gid = normalizeProductGid(rawId);
  const title =
    (payload.title as string | undefined) ||
    ((payload.product as Record<string, unknown> | undefined)?.title as
      | string
      | undefined) ||
    "Product";

  const bodyHtml = (payload.body_html as string | undefined) || "";
  const descriptionText = stripHtml(bodyHtml, 3500);

  const rawVariants = Array.isArray(payload.variants)
    ? (payload.variants as Array<{
        title?: string;
        price?: string;
        inventory_quantity?: number;
      }>)
    : [];

  const variantsSummary = rawVariants.length
    ? formatVariantsSummary(
        rawVariants.map((v) => ({
          title: v.title || "Default",
          price: v.price || "0.00",
          availableForSale:
            typeof v.inventory_quantity === "number"
              ? v.inventory_quantity > 0
              : true,
        })),
      )
    : "See product page for variant availability.";

  const tags =
    typeof payload.tags === "string" ? payload.tags : null;

  await prisma.productContext.upsert({
    where: {
      shopId_shopifyProductId: {
        shopId: shop.id,
        shopifyProductId: gid,
      },
    },
    update: {
      title,
      descriptionText,
      variantsSummary,
      tags,
    },
    create: {
      shopId: shop.id,
      shopifyProductId: gid,
      title,
      descriptionText,
      variantsSummary,
      tags,
    },
  });

  await invalidateProductCache(shop.id, gid);
}

export async function deleteProductFromWebhook(
  shopDomain: string,
  rawProductId: string | number,
) {
  const shop = await prisma.shop.findUnique({ where: { shopDomain } });
  if (!shop) return;

  const gid = normalizeProductGid(rawProductId);
  await prisma.productContext.deleteMany({
    where: { shopId: shop.id, shopifyProductId: gid },
  });
  await prisma.faqCache.deleteMany({
    where: { shopId: shop.id, shopifyProductId: gid },
  });
}
