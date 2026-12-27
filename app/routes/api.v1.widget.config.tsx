import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { isGrowthOrAbove } from "../services/billing.server";
import { generateProductQuickChips } from "../services/quick-chips.server";
import {
  authenticateSdkTenant,
  buildSdkCorsHeaders,
} from "../utils/sdk-auth.server";
import { normalizeProductGid } from "../utils/sanitize.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const origin = request.headers.get("origin");
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: buildSdkCorsHeaders(origin),
    });
  }

  const auth = await authenticateSdkTenant(request, { skipWidgetTokenCheck: true });
  if (!auth.ok) {
    return new Response(JSON.stringify({ error: auth.error }), {
      status: auth.status,
      headers: buildSdkCorsHeaders(origin),
    });
  }

  const { tenant } = auth;
  const config = tenant.shop?.widgetConfig;
  const url = new URL(request.url);
  const rawProductId = url.searchParams.get("productId")?.trim() ?? "";
  const isValidProductId =
    rawProductId.length > 0 &&
    rawProductId.length <= 64 &&
    /^[a-zA-Z0-9:_/-]+$/.test(rawProductId);
  const effectiveProductId = isValidProductId ? rawProductId : "";
  const safeProductKey = isValidProductId ? rawProductId : "all";
  const canUseRedisCache = !rawProductId || isValidProductId;

  const tenantRecord = tenant as {
    planTier?: string | null;
    subscriptionStatus?: string | null;
  };
  const isLegacyFreeOrPaused =
    tenantRecord.planTier?.toUpperCase() === "FREE" ||
    tenantRecord.planTier?.toUpperCase() === "PAUSED" ||
    (Boolean(tenantRecord.subscriptionStatus) &&
      tenantRecord.subscriptionStatus !== "ACTIVE" &&
      tenantRecord.subscriptionStatus !== "TRIALING");

  const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  const cacheKey = `faq:cfg:${tenant.id}:${safeProductKey}`;
  const responseHeaders = {
    ...buildSdkCorsHeaders(origin),
    "Cache-Control": "private, max-age=15",
    Vary: "Origin, X-Gimik-Key",
  };

  if (redisUrl && redisToken && canUseRedisCache) {
    try {
      const hit = await fetch(
        `${redisUrl.replace(/\/$/, "")}/get/${encodeURIComponent(cacheKey)}`,
        {
          headers: { Authorization: `Bearer ${redisToken}` },
          signal: AbortSignal.timeout(1500),
        },
      );
      if (hit.ok) {
        const parsed = (await hit.json()) as { result?: string | null };
        if (parsed.result) {
          return new Response(parsed.result, {
            status: 200,
            headers: responseHeaders,
          });
        }
      }
    } catch {
      // Fall back to Postgres on Redis timeout/error
    }
  }

  let quickChips: string[] = ["Shipping time?", "Return policy?", "Size & fit?"];
  if (config?.quickChips) {
    try {
      const parsed = JSON.parse(config.quickChips);
      if (Array.isArray(parsed)) {
        quickChips = parsed.map(String).slice(0, 3);
      }
    } catch {
      // Keep defaults
    }
  }

  const isDefaultChips =
    quickChips.length === 3 &&
    quickChips[0] === "Shipping time?" &&
    quickChips[1] === "Return policy?" &&
    quickChips[2] === "Size & fit?";

  const [topFaqs, product] =
    effectiveProductId && tenant.shop
      ? await Promise.all([
          prisma.faqCache.findMany({
            where: {
              shopId: tenant.shop.id,
              shopifyProductId: normalizeProductGid(effectiveProductId),
              invalidatedAt: null,
              needsReview: false,
              OR: [{ isPinned: true }, { isMerchantEdited: true }],
            },
            orderBy: [{ isPinned: "desc" }, { hitCount: "desc" }],
            take: 10,
            select: {
              originalQuestion: true,
              answerText: true,
              isPinned: true,
            },
          }),
          isDefaultChips
            ? prisma.productContext.findUnique({
                where: {
                  shopId_shopifyProductId: {
                    shopId: tenant.shop.id,
                    shopifyProductId: normalizeProductGid(effectiveProductId),
                  },
                },
                select: { title: true, tags: true, descriptionText: true },
              })
            : Promise.resolve(null),
        ])
      : [[], null];

  if (isDefaultChips && product) {
    quickChips = generateProductQuickChips(product);
  }

  const canUseAgentChat = tenantRecord.planTier
    ? isGrowthOrAbove(tenantRecord.planTier)
    : true;

  const bodyJson = JSON.stringify({
    isEnabled: isLegacyFreeOrPaused ? false : (config?.isEnabled ?? true),
    canUseAgentChat,
    headingText: config?.headingText ?? "Have a question about this product?",
    placeholderText:
      config?.placeholderText ?? "Ask about sizing, shipping, returns...",
    accentColor: config?.accentColor ?? "var(--p-color-text)",
    borderRadiusPx: config?.borderRadiusPx ?? 8,
    quickChips,
    topFaqs,
  });

  const canCacheInRedis =
    !rawProductId ||
    (isValidProductId && (Boolean(product) || topFaqs.length > 0));

  if (redisUrl && redisToken && canCacheInRedis) {
    fetch(`${redisUrl.replace(/\/$/, "")}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redisToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([["SET", cacheKey, bodyJson, "EX", "20"]]),
      signal: AbortSignal.timeout(1500),
    }).catch(() => {});
  }

  return new Response(bodyJson, {
    status: 200,
    headers: responseHeaders,
  });
};
