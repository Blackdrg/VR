import prisma from "../db.server";
import { logError } from "../utils/logger.server";
import { normalizeProductGid, stripHtml } from "../utils/sanitize.server";
import { ensureShopRecord } from "./billing.server";
import {
  invalidateProductCache,
  invalidateShopCache,
} from "./cache.server";
import { saveProductEmbedding } from "./embeddings.server";
import { enqueueCloudTask, isCloudTasksConfigured } from "./tasks.server";

interface AdminGraphqlClient {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
}

export interface VariantRecord {
  id: string;
  title: string;
  price: string;
  availableForSale: boolean;
}

const THROTTLE_THRESHOLD = 150;
const POLICY_STALE_MS = 24 * 60 * 60 * 1000;
const SYNC_LOCK_STALE_MS = 10 * 60 * 1000;

async function throttleIfNeeded(json: unknown): Promise<void> {
  const cost = (
    json as {
      extensions?: {
        cost?: {
          throttleStatus?: {
            currentlyAvailable?: number;
          };
        };
      };
    }
  )?.extensions?.cost?.throttleStatus;

  if (
    typeof cost?.currentlyAvailable === "number" &&
    cost.currentlyAvailable < THROTTLE_THRESHOLD
  ) {
    const jitterMs = 800 + Math.floor(Math.random() * 400);
    await new Promise((resolve) => setTimeout(resolve, jitterMs));
  }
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
            id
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

const SHOP_GID_QUERY = `#graphql
  query ShopGidForMetafields {
    shop {
      id
    }
  }
`;

const LAUNCHER_METAFIELDS_SET_MUTATION = `#graphql
  mutation SetGimikLauncherMetafields($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      userErrors {
        field
        message
      }
    }
  }
`;

/**
 * Writes the tenant's publishableKey and SHOPIFY_APP_URL to Shopify Shop metafields
 * (`gimik_faq.publishable_key` and `gimik_faq.api_base`) so Theme Editor embeds
 * auto-populate with zero manual copy-pasting. Non-fatal on error.
 */
export async function syncShopLauncherMetafields(
  admin: AdminGraphqlClient,
  shopId: string,
  tenantId?: string | null,
): Promise<void> {
  try {
    let resolvedTenantId = tenantId ?? null;
    if (!resolvedTenantId) {
      const shopRow = await prisma.shop.findUnique({
        where: { id: shopId },
        select: { tenantId: true },
      });
      resolvedTenantId = shopRow?.tenantId ?? null;
    }

    const tenant = resolvedTenantId
      ? await prisma.tenant.findUnique({
          where: { id: resolvedTenantId },
          select: { publishableKey: true },
        })
      : null;

    const publishableKey = tenant?.publishableKey?.trim() || "";
    const apiBase = (process.env.SHOPIFY_APP_URL || "").trim().replace(/\/$/, "");
    if (!publishableKey && !apiBase) return;

    const shopRes = await admin.graphql(SHOP_GID_QUERY);
    const shopJson = (await shopRes.json()) as {
      data?: { shop?: { id?: string } };
    };
    const shopGid = shopJson.data?.shop?.id;
    if (!shopGid) return;

    const metafields: Array<{
      ownerId: string;
      namespace: string;
      key: string;
      type: string;
      value: string;
    }> = [];

    if (publishableKey) {
      metafields.push({
        ownerId: shopGid,
        namespace: "gimik_faq",
        key: "publishable_key",
        type: "single_line_text_field",
        value: publishableKey,
      });
    }
    if (apiBase) {
      metafields.push({
        ownerId: shopGid,
        namespace: "gimik_faq",
        key: "api_base",
        type: "single_line_text_field",
        value: apiBase,
      });
    }

    if (metafields.length > 0) {
      await admin.graphql(LAUNCHER_METAFIELDS_SET_MUTATION, {
        variables: { metafields },
      });
    }
  } catch (err) {
    logError("sync_launcher_metafields_failed", err, { shopId });
  }
}

/**
 * Best-effort sync of up to 10 active pinned FAQs onto a Shopify product's
 * `gimik_faq.pinned_faqs` JSON metafield so `faq-box.liquid` can render
 * server-side `FAQPage` JSON-LD for search & AI crawlers.
 */
export async function syncPinnedFaqsMetafield(
  admin: AdminGraphqlClient | null,
  shopId: string,
  shopifyProductId: string,
): Promise<void> {
  if (!admin || !shopifyProductId || shopifyProductId === "STOREWIDE") return;
  try {
    const pinned = await prisma.faqCache.findMany({
      where: {
        shopId,
        shopifyProductId,
        isPinned: true,
        invalidatedAt: null,
      },
      orderBy: [{ hitCount: "desc" }, { updatedAt: "desc" }],
      take: 10,
      select: { originalQuestion: true, answerText: true },
    });
    const payload = pinned.map((p) => ({
      question: p.originalQuestion,
      answer: p.answerText,
    }));
    await admin.graphql(LAUNCHER_METAFIELDS_SET_MUTATION, {
      variables: {
        metafields: [
          {
            ownerId: shopifyProductId,
            namespace: "gimik_faq",
            key: "pinned_faqs",
            type: "json",
            value: JSON.stringify(payload),
          },
        ],
      },
    });
  } catch (err) {
    logError("sync_pinned_faqs_metafield_failed", err, { shopId, shopifyProductId });
  }
}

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

function serializeVariantsJson(variants: VariantRecord[]): string | null {
  if (!variants.length) return null;
  return JSON.stringify(variants.slice(0, 50));
}

/**
 * Syncs store contact email, legal policies, and relevant FAQ/sizing pages.
 */
export async function syncPoliciesAndPages(
  admin: AdminGraphqlClient,
  shopId: string,
  existingSupportEmail: string | null,
): Promise<{ supportEmail: string | null; currencyCode: string }> {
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
  await throttleIfNeeded(policyJson);

  const shopData = policyJson.data?.shop;
  const currencyCode = shopData?.currencyCode || "USD";
  const supportEmail =
    shopData?.contactEmail || shopData?.email || existingSupportEmail || null;

  await prisma.shop.update({
    where: { id: shopId },
    data: { supportEmail, policiesSyncedAt: new Date() },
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
    await throttleIfNeeded(pagesJson);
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

  const nextShippingPolicy = stripHtml(shopData?.shippingPolicy?.body, 4000) || null;
  const nextRefundPolicy = stripHtml(shopData?.refundPolicy?.body, 4000) || null;
  const nextPrivacyPolicy = stripHtml(shopData?.privacyPolicy?.body, 4000) || null;

  const existingPolicy = await prisma.policyContext.findUnique({
    where: { shopId },
    select: {
      shippingPolicy: true,
      refundPolicy: true,
      privacyPolicy: true,
      storePagesContext: true,
    },
  });

  const policyChanged =
    !existingPolicy ||
    (existingPolicy.shippingPolicy ?? null) !== nextShippingPolicy ||
    (existingPolicy.refundPolicy ?? null) !== nextRefundPolicy ||
    (existingPolicy.privacyPolicy ?? null) !== nextPrivacyPolicy ||
    (storePagesContext !== null &&
      (existingPolicy.storePagesContext ?? null) !== storePagesContext);

  await prisma.policyContext.upsert({
    where: { shopId },
    update: {
      shippingPolicy: nextShippingPolicy,
      refundPolicy: nextRefundPolicy,
      privacyPolicy: nextPrivacyPolicy,
      ...(storePagesContext !== null ? { storePagesContext } : {}),
    },
    create: {
      shopId,
      shippingPolicy: nextShippingPolicy,
      refundPolicy: nextRefundPolicy,
      privacyPolicy: nextPrivacyPolicy,
      storePagesContext,
    },
  });

  if (policyChanged) {
    await invalidateShopCache(shopId);
  }

  return { supportEmail, currencyCode };
}

/**
 * Periodically reconciles policies & store pages when stale (> 24h), since
 * Shopify does not emit webhooks for Shipping/Refund policy or Page edits.
 */
export async function syncPoliciesIfStale(
  admin: AdminGraphqlClient,
  shopDomain: string,
): Promise<boolean> {
  const shop = await ensureShopRecord(shopDomain);
  if (
    shop.policiesSyncedAt &&
    Date.now() - shop.policiesSyncedAt.getTime() < POLICY_STALE_MS
  ) {
    return false;
  }
  await syncPoliciesAndPages(admin, shop.id, shop.supportEmail);
  return true;
}

/**
 * Pulls shop contact email, legal policies, and paginated products from the
 * Shopify Admin GraphQL API (2026-10) and stores compact plain-text context in DB.
 * Uses GraphQL cost throttle backoff and only prunes deleted products if all pages succeed.
 */
export async function syncShopAndCatalog(
  admin: AdminGraphqlClient,
  shopDomain: string,
) {
  const shop = await ensureShopRecord(shopDomain);
  await prisma.shop.update({
    where: { id: shop.id },
    data: { syncStatus: "SYNCING" },
  });

  try {
    // 1. Sync policies & support email
    const { supportEmail, currencyCode } = await syncPoliciesAndPages(
      admin,
      shop.id,
      shop.supportEmail,
    );

    // 1b. Auto-populate Theme Extension launcher metafields (non-fatal)
    await syncShopLauncherMetafields(admin, shop.id, shop.tenantId);

    // 2. Sync products with cursor pagination + GraphQL throttle backoff
    let cursor: string | null = null;
    let hasNextPage = true;
    let syncedCount = 0;
    let allPagesSucceeded = true;
    const syncedProductIds: string[] = [];

    while (hasNextPage) {
      const prodRes = await admin.graphql(PRODUCTS_PAGE_QUERY, {
        variables: { cursor },
      });
      const prodJson = (await prodRes.json()) as {
        errors?: unknown[];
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
                  id: string;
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

      await throttleIfNeeded(prodJson);

      if (prodJson.errors?.length) {
        allPagesSucceeded = false;
        break;
      }

      const page = prodJson.data?.products;
      if (!page) {
        allPagesSucceeded = false;
        break;
      }

      for (const product of page.nodes) {
        const gid = normalizeProductGid(product.id);
        syncedProductIds.push(gid);
        const descriptionText = stripHtml(product.descriptionHtml, 3500);
        const variantNodes = product.variants?.nodes ?? [];
        const variantsSummary = formatVariantsSummary(variantNodes, currencyCode);
        const variantsJson = serializeVariantsJson(
          variantNodes.map((v) => ({
            id: v.id,
            title: v.title,
            price: v.price,
            availableForSale: v.availableForSale,
          })),
        );
        const tags = product.tags?.length ? product.tags.join(", ") : null;
        const metafieldsSummary = formatMetafieldsSummary(
          product.metafields?.nodes ?? [],
        );

        const savedProduct = await prisma.productContext.upsert({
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
            variantsJson,
            tags,
            metafieldsSummary,
          },
          create: {
            shopId: shop.id,
            shopifyProductId: gid,
            title: product.title,
            descriptionText,
            variantsSummary,
            variantsJson,
            tags,
            metafieldsSummary,
          },
        });
        void saveProductEmbedding(
          savedProduct.id,
          `${product.title}\n${descriptionText}\n${tags || ""}`,
        ).catch(() => {});
        syncedCount += 1;
      }

      hasNextPage = page.pageInfo.hasNextPage;
      cursor = page.pageInfo.endCursor;
    }

    if (allPagesSucceeded && syncedProductIds.length > 0) {
      await prisma.productContext.deleteMany({
        where: {
          shopId: shop.id,
          shopifyProductId: { notIn: syncedProductIds },
        },
      });
    }

    await prisma.shop.update({
      where: { id: shop.id },
      data: {
        syncStatus: allPagesSucceeded ? "IDLE" : "FAILED",
        lastSyncedAt: new Date(),
      },
    });

    if (allPagesSucceeded && syncedCount > 0 && isCloudTasksConfigured()) {
      void enqueueCloudTask({
        queue: "catalog-sync",
        path: "/internal/tasks/cron-worker",
        payload: { job: "cache_warm", shopId: shop.id },
      }).catch(() => {});
    }

    return { syncedCount, supportEmail, allPagesSucceeded };
  } catch (err) {
    await prisma.shop
      .update({
        where: { id: shop.id },
        data: { syncStatus: "FAILED" },
      })
      .catch(() => {});
    throw err;
  }
}

/**
 * Triggers a non-blocking background catalog sync so large stores don't time
 * out HTTP requests during afterAuth or manual dashboard syncs.
 */
export async function startBackgroundSync(
  admin: AdminGraphqlClient,
  shopDomain: string,
): Promise<{ started: boolean }> {
  const shop = await ensureShopRecord(shopDomain);
  const isAlreadySyncing =
    shop.syncStatus === "SYNCING" &&
    Date.now() - shop.updatedAt.getTime() < SYNC_LOCK_STALE_MS;

  if (isAlreadySyncing) {
    return { started: false };
  }

  await prisma.shop.update({
    where: { id: shop.id },
    data: { syncStatus: "SYNCING" },
  });

  void syncShopAndCatalog(admin, shopDomain).catch((err) => {
    logError("background_sync_failed", err, { shopDomain });
  });

  return { started: true };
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
        id?: string | number;
        admin_graphql_api_id?: string;
        title?: string;
        price?: string;
        inventory_quantity?: number;
      }>)
    : [];

  const mappedVariants: VariantRecord[] = rawVariants.map((v) => ({
    id:
      v.admin_graphql_api_id ||
      (v.id ? `gid://shopify/ProductVariant/${v.id}` : ""),
    title: v.title || "Default",
    price: v.price || "0.00",
    availableForSale:
      typeof v.inventory_quantity === "number"
        ? v.inventory_quantity > 0
        : true,
  }));

  const variantsSummary = mappedVariants.length
    ? formatVariantsSummary(mappedVariants)
    : "See product page for variant availability.";
  const variantsJson = serializeVariantsJson(mappedVariants);

  const tags =
    typeof payload.tags === "string" ? payload.tags : null;

  const existingProduct = await prisma.productContext.findUnique({
    where: {
      shopId_shopifyProductId: {
        shopId: shop.id,
        shopifyProductId: gid,
      },
    },
    select: {
      title: true,
      descriptionText: true,
      variantsSummary: true,
      variantsJson: true,
      tags: true,
    },
  });

  const productChanged =
    !existingProduct ||
    existingProduct.title !== title ||
    (existingProduct.descriptionText ?? null) !== (descriptionText ?? null) ||
    (existingProduct.variantsSummary ?? null) !== (variantsSummary ?? null) ||
    (existingProduct.variantsJson ?? null) !== variantsJson ||
    (existingProduct.tags ?? null) !== (tags ?? null);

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
      variantsJson,
      tags,
    },
    create: {
      shopId: shop.id,
      shopifyProductId: gid,
      title,
      descriptionText,
      variantsSummary,
      variantsJson,
      tags,
    },
  });

  if (productChanged) {
    await invalidateProductCache(shop.id, gid);
  }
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
