import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { ensureShopRecord } from "../services/billing.server";
import { verifyAppProxyHmac } from "../utils/proxy-hmac.server";
import { normalizeProductGid } from "../utils/sanitize.server";

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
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
        },
        orderBy: { hitCount: "desc" },
        take: 3,
        select: {
          originalQuestion: true,
          answerText: true,
        },
      })
    : [];

  return jsonResponse({
    isEnabled: config?.isEnabled ?? true,
    headingText: config?.headingText ?? "Have a question about this product?",
    placeholderText:
      config?.placeholderText ?? "Ask about sizing, shipping, returns...",
    accentColor: config?.accentColor ?? "#111827",
    borderRadiusPx: config?.borderRadiusPx ?? 8,
    quickChips,
    topFaqs,
  });
};
