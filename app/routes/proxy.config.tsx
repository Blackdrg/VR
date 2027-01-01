import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { ensureShopRecord, isPaidPlanTier } from "../services/billing.server";
import { recordAuditLog } from "../utils/audit.server";
import { verifyAppProxyHmac } from "../utils/proxy-hmac.server";
import { normalizeProductGid } from "../utils/sanitize.server";

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=15, stale-while-revalidate=30",
    },
  });
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  if (!verifyAppProxyHmac(url)) {
    return jsonResponse({ error: "Invalid proxy signature" }, 401);
  }

  const shopDomain = url.searchParams.get("shop");
  if (!shopDomain) {
    return jsonResponse({ error: "Missing shop parameter" }, 400);
  }

  const shop = await ensureShopRecord(shopDomain);
  const config = shop.widgetConfig;

  // Fire-and-forget live storefront ping marker for onboarding checklist verification
  if (typeof prisma.auditLog?.findFirst === "function") {
    prisma.auditLog
      .findFirst({
        where: { shopId: shop.id, action: "STOREFRONT_PING_VERIFIED" },
        select: { id: true },
      })
      .then((existing) => {
        if (!existing) {
          return recordAuditLog({
            shopId: shop.id,
            tenantId: shop.tenantId ?? undefined,
            actor: "storefront_proxy",
            action: "STOREFRONT_PING_VERIFIED",
            resource: shopDomain,
          });
        }
      })
      .catch(() => {});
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

  const rawProductId = url.searchParams.get("productId");
  const topFaqs = rawProductId
    ? await prisma.faqCache.findMany({
        where: {
          shopId: shop.id,
          shopifyProductId: normalizeProductGid(rawProductId),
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
      })
    : [];

  return jsonResponse({
    isEnabled: isPaidPlanTier(shop.planTier) ? (config?.isEnabled ?? true) : false,
    headingText: config?.headingText ?? "Have a question about this product?",
    placeholderText:
      config?.placeholderText ?? "Ask about sizing, shipping, returns...",
    accentColor: config?.accentColor ?? "var(--p-color-text)",
    borderRadiusPx: config?.borderRadiusPx ?? 8,
    quickChips,
    topFaqs,
  });
};
