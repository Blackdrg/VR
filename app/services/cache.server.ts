import crypto from "node:crypto";
import prisma from "../db.server";

/**
 * Lowercases, trims, strips punctuation, and collapses whitespace so equivalent
 * shopper questions ("Does this ship to Canada?" / "does this ship to canada") share a cache key.
 */
export function normalizeQuestion(question: string): string {
  return question
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ");
}

export function hashQuestion(normalizedQuestion: string): string {
  return crypto.createHash("sha256").update(normalizedQuestion).digest("hex");
}

export async function lookupCachedAnswer(
  shopId: string,
  shopifyProductId: string,
  rawQuestion: string,
) {
  const normalized = normalizeQuestion(rawQuestion);
  const questionHash = hashQuestion(normalized);

  const cached = await prisma.faqCache.findUnique({
    where: {
      shopId_shopifyProductId_questionHash: {
        shopId,
        shopifyProductId,
        questionHash,
      },
    },
  });

  if (cached) {
    await prisma.faqCache.update({
      where: { id: cached.id },
      data: { hitCount: { increment: 1 } },
    });
    return {
      hit: true as const,
      questionHash,
      answerText: cached.answerText,
      isMerchantEdited: cached.isMerchantEdited,
      cacheId: cached.id,
    };
  }

  // Fuzzy fallback via PostgreSQL pg_trgm (matches e.g. "Does this ship to UK?" vs "Do you ship to the UK?")
  try {
    const fuzzyMatches = await prisma.$queryRaw<
      Array<{ id: string; answerText: string; isMerchantEdited: boolean }>
    >`
      SELECT id, "answerText", "isMerchantEdited"
      FROM "FaqCache"
      WHERE "shopId" = ${shopId}
        AND "shopifyProductId" = ${shopifyProductId}
        AND similarity(lower("originalQuestion"), ${normalized}) >= 0.6
      ORDER BY similarity(lower("originalQuestion"), ${normalized}) DESC
      LIMIT 1
    `;
    const match = fuzzyMatches[0];
    if (match) {
      await prisma.faqCache.update({
        where: { id: match.id },
        data: { hitCount: { increment: 1 } },
      });
      return {
        hit: true as const,
        questionHash,
        answerText: match.answerText,
        isMerchantEdited: match.isMerchantEdited,
        cacheId: match.id,
      };
    }
  } catch {
    // pg_trgm extension may not be enabled yet; fall through to cache miss
  }

  return {
    hit: false as const,
    questionHash,
    normalized,
  };
}

export async function saveCachedAnswer(params: {
  shopId: string;
  shopifyProductId: string;
  questionHash: string;
  originalQuestion: string;
  answerText: string;
}) {
  const existing = await prisma.faqCache.findUnique({
    where: {
      shopId_shopifyProductId_questionHash: {
        shopId: params.shopId,
        shopifyProductId: params.shopifyProductId,
        questionHash: params.questionHash,
      },
    },
  });

  if (existing?.isMerchantEdited) {
    return existing;
  }

  return prisma.faqCache.upsert({
    where: {
      shopId_shopifyProductId_questionHash: {
        shopId: params.shopId,
        shopifyProductId: params.shopifyProductId,
        questionHash: params.questionHash,
      },
    },
    update: {
      answerText: params.answerText,
      originalQuestion: params.originalQuestion,
    },
    create: {
      shopId: params.shopId,
      shopifyProductId: params.shopifyProductId,
      questionHash: params.questionHash,
      originalQuestion: params.originalQuestion,
      answerText: params.answerText,
    },
  });
}

/**
 * Invalidates non-merchant-edited cached answers when a product is updated.
 */
export async function invalidateProductCache(
  shopId: string,
  shopifyProductId: string,
) {
  return prisma.faqCache.deleteMany({
    where: {
      shopId,
      shopifyProductId,
      isMerchantEdited: false,
    },
  });
}
