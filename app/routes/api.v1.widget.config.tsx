import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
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

  const auth = await authenticateSdkTenant(request);
  if (!auth.ok) {
    return new Response(JSON.stringify({ error: auth.error }), {
      status: auth.status,
      headers: buildSdkCorsHeaders(origin),
    });
  }

  const { tenant } = auth;
  const config = tenant.shop?.widgetConfig;
  const url = new URL(request.url);
  const rawProductId = url.searchParams.get("productId");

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

  const topFaqs =
    rawProductId && tenant.shop
      ? await prisma.faqCache.findMany({
          where: {
            shopId: tenant.shop.id,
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

  return new Response(
    JSON.stringify({
      isEnabled: config?.isEnabled ?? true,
      headingText: config?.headingText ?? "Have a question about this product?",
      placeholderText:
        config?.placeholderText ?? "Ask about sizing, shipping, returns...",
      accentColor: config?.accentColor ?? "#111827",
      borderRadiusPx: config?.borderRadiusPx ?? 8,
      quickChips,
      topFaqs,
    }),
    {
      status: 200,
      headers: {
        ...buildSdkCorsHeaders(origin),
        "Cache-Control": "public, max-age=15, stale-while-revalidate=30",
      },
    },
  );
};
