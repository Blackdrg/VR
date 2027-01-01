import prisma from "../db.server";
import { generateEmbedding, toPgVectorLiteral } from "./embeddings.server";

export interface CatalogSearchParams {
  shopId: string;
  query: string;
  maxPrice?: number;
  inStockOnly?: boolean;
  limit?: number;
}

export interface CatalogSearchItem {
  shopifyProductId: string;
  title: string;
  descriptionSnippet: string;
  tags: string | null;
  matchingVariants: Array<{
    id: string;
    title: string;
    price: string;
    availableForSale: boolean;
  }>;
}

/**
 * Searches a store's indexed ProductContext catalog using keyword matching
 * plus structured price and stock filters over variantsJson.
 */
export async function searchCatalogProducts(
  params: CatalogSearchParams,
): Promise<CatalogSearchItem[]> {
  const maxCandidates = Math.min(25, (params.limit ?? 5) * 3);

  // 1. Try pgvector semantic search first when embeddings are available
  type CandidateRow = {
    shopifyProductId: string;
    title: string;
    descriptionText: string;
    tags: string | null;
    variantsJson: string | null;
  };
  let candidates: CandidateRow[] = [];

  const queryVector = await generateEmbedding(params.query);
  if (queryVector) {
    try {
      const literal = toPgVectorLiteral(queryVector);
      candidates = await prisma.$queryRaw<CandidateRow[]>`
        SELECT "shopifyProductId", title, "descriptionText", tags, "variantsJson"
        FROM "ProductContext"
        WHERE "shopId" = ${params.shopId}
          AND embedding IS NOT NULL
        ORDER BY embedding <=> ${literal}::vector
        LIMIT ${maxCandidates}
      `;
    } catch {
      candidates = [];
    }
  }

  // 2. Fallback / supplement with keyword search
  if (candidates.length === 0) {
    const tokens = params.query
      .toLowerCase()
      .split(/\s+/)
      .map((t) => t.replace(/[^\p{L}\p{M}\p{N}]/gu, ""))
      .filter((t) => t.length >= 2);

    candidates = await prisma.productContext.findMany({
      where: {
        shopId: params.shopId,
        ...(tokens.length
          ? {
              OR: tokens.flatMap((token) => [
                { title: { contains: token, mode: "insensitive" as const } },
                { descriptionText: { contains: token, mode: "insensitive" as const } },
                { tags: { contains: token, mode: "insensitive" as const } },
              ]),
            }
          : {}),
      },
      take: maxCandidates,
    });
  }

  const results: CatalogSearchItem[] = [];

  for (const product of candidates) {
    let variants: Array<{
      id: string;
      title: string;
      price: string;
      availableForSale: boolean;
    }> = [];
    if (product.variantsJson) {
      try {
        variants = JSON.parse(product.variantsJson) as typeof variants;
      } catch {
        variants = [];
      }
    }

    const filteredVariants = variants.filter((v) => {
      if (params.inStockOnly && !v.availableForSale) return false;
      if (typeof params.maxPrice === "number") {
        const numericPrice = Number(String(v.price).replace(/[^0-9.]/g, ""));
        if (Number.isFinite(numericPrice) && numericPrice > params.maxPrice) {
          return false;
        }
      }
      return true;
    });

    if (
      (params.inStockOnly || typeof params.maxPrice === "number") &&
      variants.length > 0 &&
      filteredVariants.length === 0
    ) {
      continue;
    }

    results.push({
      shopifyProductId: product.shopifyProductId,
      title: product.title,
      descriptionSnippet: product.descriptionText.slice(0, 240),
      tags: product.tags,
      matchingVariants: (filteredVariants.length ? filteredVariants : variants).slice(
        0,
        5,
      ),
    });

    if (results.length >= (params.limit ?? 5)) break;
  }

  return results;
}
