import { searchCatalogProducts } from "./catalog-search.server";

export interface AlternativeRescueCard {
  shopifyProductId: string;
  title: string;
  price: string | null;
  variantId: string | null;
  variantTitle: string | null;
  availableForSale: boolean;
  canAjaxCart: boolean;
  url: string | null;
  reason: string;
}

const DISQUALIFYING_ANSWER_PATTERN =
  /\b(no,|not\s+available|doesn't\s+fit|does\s+not\s+fit|won't\s+fit|will\s+not\s+fit|not\s+compatible|incompatible|only\s+fits|only\s+available|only\s+comes\s+in|out\s+of\s+stock|sold\s+out|unfortunately|doesn't\s+come\s+in|does\s+not\s+come\s+in|not\s+made\s+of|not\s+waterproof|not\s+machine\s+washable|cannot\s+accommodate|too\s+small\s+for)\b/i;

const ALTERNATIVE_INTENT_PATTERN =
  /\b(alternative|instead|similar|other\s+option|bigger|smaller|larger|cheaper|different\s+material)\b/i;

export function isDisqualifyingQuestionOrAnswer(
  question: string,
  answer: string,
): boolean {
  return (
    DISQUALIFYING_ANSWER_PATTERN.test(answer) ||
    ALTERNATIVE_INTENT_PATTERN.test(question)
  );
}

function extractNumericVariantId(rawId: string | undefined | null): string | null {
  if (!rawId) return null;
  const digits = String(rawId).replace(/\D/g, "");
  return digits || null;
}

/**
 * When a shopper asks a disqualifying question and the answer is No / unavailable,
 * queries the store's ProductContext pgvector index to surface 1-click recommended
 * alternative product cards right inside the AI answer.
 */
export async function findAlternativeRescueProducts(params: {
  shopId: string;
  currentProductId: string;
  question: string;
  answer: string;
  platform?: "SHOPIFY" | "STANDALONE";
  limit?: number;
}): Promise<AlternativeRescueCard[]> {
  if (!isDisqualifyingQuestionOrAnswer(params.question, params.answer)) {
    return [];
  }

  const limit = Math.min(3, Math.max(1, params.limit ?? 2));
  const isShopify = (params.platform ?? "SHOPIFY") === "SHOPIFY";

  try {
    const candidates = await searchCatalogProducts({
      shopId: params.shopId,
      query: params.question,
      inStockOnly: true,
      limit: limit + 3,
    });

    const filtered = candidates.filter(
      (c) => c.shopifyProductId !== params.currentProductId,
    );

    return filtered.slice(0, limit).map((item) => {
      const topVariant = item.matchingVariants[0] ?? null;
      const numericVariantId = extractNumericVariantId(topVariant?.id);
      return {
        shopifyProductId: item.shopifyProductId,
        title: item.title,
        price: topVariant?.price ?? null,
        variantId: numericVariantId,
        variantTitle: topVariant?.title ?? null,
        availableForSale: topVariant?.availableForSale ?? true,
        canAjaxCart: isShopify && Boolean(numericVariantId),
        url: isShopify
          ? `/search?q=${encodeURIComponent(item.title)}&type=product`
          : null,
        reason: "Recommended alternative in stock",
      };
    });
  } catch {
    return [];
  }
}
