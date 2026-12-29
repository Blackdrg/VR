import crypto from "node:crypto";
import prisma from "../db.server";
import { redactPii } from "../utils/pii-redact.server";
import { maskPii } from "../utils/pii-mask.server";
import {
  generateEmbedding,
  saveFaqCacheEmbedding,
  toPgVectorLiteral,
} from "./embeddings.server";

export const FUZZY_SIMILARITY_THRESHOLD = 0.82;
export const SEMANTIC_PRODUCT_THRESHOLD = 0.94;
export const SEMANTIC_POLICY_THRESHOLD = 0.96;

/**
 * Returns true if the question contains numbers, dimensions, or standalone
 * apparel/product size tokens (e.g., 5'10, 220V, XL, M), where fuzzy cache
 * matching could dangerously serve an answer for the wrong spec/size.
 */
export function shouldSkipFuzzyMatch(question: string): boolean {
  if (/\d/.test(question)) {
    return true;
  }
  return /\b(xxs|xs|s|m|l|xl|xxl|xxxl)\b/i.test(question);
}

/**
 * Lowercases, trims, strips punctuation, and collapses whitespace so equivalent
 * shopper questions ("Does this ship to Canada?" / "does this ship to canada") share a cache key.
 */
export function normalizeQuestion(question: string): string {
  return question
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ");
}

export function hashQuestion(normalizedQuestion: string): string {
  return crypto.createHash("sha256").update(normalizedQuestion).digest("hex");
}

export function buildScopedQuestionKey(
  normalizedQuestion: string,
  variantId?: string | null,
): string {
  return variantId ? `${normalizedQuestion}::variant:${variantId}` : normalizedQuestion;
}

const DYNAMIC_QUERY_PATTERNS: RegExp[] = [
  // English
  /\b(in\s+stock|out\s+of\s+stock|available|availability|how\s+many\s+left|how\s+much(\s+is|\s+does|\s+for)?|what('?s|\s+is)\s+the\s+price|on\s+sale|price|cost|discount|promo\s*code|coupon|delivery\s+date|arrive\s+by|shipping\s+time\s+to|when\s+will\s+it\s+arrive)\b/i,
  // French
  /\b(en\s+stock|rupture\s+de\s+stock|disponible|disponibilit[ée]|combien\s+reste|prix|co[ûu]t|combien\s+co[ûu]te|en\s+promo(tion)?|r[ée]duction|code\s+promo|date\s+de\s+livraison|d[ée]lai\s+de\s+livraison)\b/i,
  // German
  /\b(auf\s+lager|vorr[äa]tig|verf[üu]gbar|verf[üu]gbarkeit|wie\s+viel\s+noch|preis|kosten|wie\s+viel\s+kostet|im\s+angebot|rabatt|gutschein|lieferdatum|lieferzeit|wann\s+kommt)\b/i,
  // Spanish
  /\b(en\s+stock|agotado|disponible|disponibilidad|cu[áa]ntos\s+quedan|precio|cuesta|cu[áa]nto\s+cuesta|en\s+oferta|descuento|c[óo]digo\s+promocional|cup[óo]n|fecha\s+de\s+entrega|tiempo\s+de\s+env[íi]o)\b/i,
  // Hindi (no \b for Devanagari)
  /(कीमत|दाम|मूल्य|कितने का|कितना का|स्टॉक|उपलब्ध|उपलब्धता|बचा है|छूट|डिस्काउंट|ऑफर|कूपन|डिलीवरी|कब तक मिलेगा)/,
  // Hinglish
  /\b(kimat|keemat|daam|kitne\s+ka|kitna\s+ka|rupaye|rupaya|stock\s+mein|available\s+hai|mil\s+jayega)\b/i,
  // German / French / Spanish price & stock
  /\b(preis|kostet|kosten|auf\s+lager|vorrätig|ausverkauft|prix|coûte|rupture\s+de\s+stock|épuisé|precio|cuesta|agotado|sin\s+stock|disponible)\b/i,
  // Arabic (no \b for Arabic script)
  /(السعر|سعر|التكلفة|بكم|كم سعر|متوفر|المخزون|نفذ|نفد|خصم|تخفيض|كوبون|كود خصم|تاريخ التوصيل|موعد التوصيل|متى يصل)/,
];

const DYNAMIC_ANSWER_PATTERNS: RegExp[] = [
  /[$€£₹¥]\s*\d+|\b(USD|EUR|GBP|INR|AED|SAR|Rs\.?)\s*\d+|\d+\s*(rupees?|rs\.?)\b/i,
  /\b(\d+\s+(in\s+stock|left|available|remaining|units?)|currently\s+(in|out\s+of)\s+stock|sold\s+out|out\s+of\s+stock)\b/i,
  /(स्टॉक में|उपलब्ध है|متوفر في المخزون|ausverkauft|rupture de stock|agotado)/i,
];

/**
 * Volatility classifier (< 2ms): returns true for live-state queries
 * (stock, price, discounts, delivery dates) that must bypass FaqCache.
 */
export function isDynamicQuery(question: string): boolean {
  if (!question) return false;
  return DYNAMIC_QUERY_PATTERNS.some((re) => re.test(question));
}

export function isDynamicAnswer(
  answer: string,
  options?: { isMerchantApproved?: boolean },
): boolean {
  if (!answer || options?.isMerchantApproved) return false;
  return DYNAMIC_ANSWER_PATTERNS.some((re) => re.test(answer));
}

export async function lookupCachedAnswer(
  shopId: string,
  shopifyProductId: string,
  rawQuestion: string,
  variantId?: string | null,
) {
  const normalized = normalizeQuestion(rawQuestion);
  const questionHash = hashQuestion(buildScopedQuestionKey(normalized, variantId));

  if (isDynamicQuery(rawQuestion)) {
    return { hit: false as const, questionHash, bypassedDynamic: true };
  }

  const now = new Date();
  const cached = await prisma.faqCache.findUnique({
    where: {
      shopId_shopifyProductId_questionHash: {
        shopId,
        shopifyProductId,
        questionHash,
      },
    },
  });

  if (
    cached &&
    !cached.invalidatedAt &&
    !cached.needsReview &&
    (!cached.expiresAt || cached.expiresAt > now)
  ) {
    prisma.faqCache
      .update({
        where: { id: cached.id },
        data: { hitCount: { increment: 1 } },
      })
      .catch(() => {});
    return {
      hit: true as const,
      questionHash,
      answerText: cached.answerText,
      isMerchantEdited: cached.isMerchantEdited,
      isMerchantApproved: Boolean(cached.isPinned || cached.isMerchantEdited),
      cacheId: cached.id,
    };
  }

  // L2: pgvector semantic lookup (cosine >= 0.94 PRODUCT, >= 0.96 POLICY) + pg_trgm fallback
  if (!variantId && !shouldSkipFuzzyMatch(rawQuestion)) {
    try {
      const vec = await generateEmbedding(normalized);
      if (vec) {
        const literal = toPgVectorLiteral(vec);
        const semanticMatches = await prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SET LOCAL hnsw.iterative_scan = strict_order`;
          return tx.$queryRaw<
            Array<{
              id: string;
              answerText: string;
              isMerchantEdited: boolean;
              scope: string;
              similarity: number;
            }>
          >`
            SELECT id, "answerText", "isMerchantEdited", scope,
                   1 - (embedding <=> ${literal}::vector) AS similarity
            FROM "FaqCache"
            WHERE "shopId" = ${shopId}
              AND "shopifyProductId" = ${shopifyProductId}
              AND "invalidatedAt" IS NULL
              AND "needsReview" = false
              AND ("expiresAt" IS NULL OR "expiresAt" > NOW())
              AND embedding IS NOT NULL
            ORDER BY embedding <=> ${literal}::vector
            LIMIT 1
          `;
        });
        const sem = semanticMatches[0];
        const minSim =
          sem?.scope === "POLICY"
            ? SEMANTIC_POLICY_THRESHOLD
            : SEMANTIC_PRODUCT_THRESHOLD;
        if (sem && Number(sem.similarity) >= minSim) {
          prisma.faqCache
            .update({
              where: { id: sem.id },
              data: { hitCount: { increment: 1 } },
            })
            .catch(() => {});
          return {
            hit: true as const,
            questionHash,
            answerText: sem.answerText,
            isMerchantEdited: sem.isMerchantEdited,
            isMerchantApproved: Boolean(sem.isMerchantEdited),
            cacheId: sem.id,
          };
        }
      }
    } catch {
      // pgvector unavailable locally or query skipped; fall back to pg_trgm
    }

    try {
      const fuzzyMatches = await prisma.$queryRaw<
        Array<{ id: string; answerText: string; isMerchantEdited: boolean }>
      >`
        SELECT id, "answerText", "isMerchantEdited"
        FROM "FaqCache"
        WHERE "shopId" = ${shopId}
          AND "shopifyProductId" = ${shopifyProductId}
          AND "invalidatedAt" IS NULL
          AND "needsReview" = false
          AND ("expiresAt" IS NULL OR "expiresAt" > NOW())
          AND similarity(lower("originalQuestion"), ${normalized}) >= ${FUZZY_SIMILARITY_THRESHOLD}
        ORDER BY similarity(lower("originalQuestion"), ${normalized}) DESC
        LIMIT 1
      `;
      const match = fuzzyMatches[0];
      if (match) {
        prisma.faqCache
          .update({
            where: { id: match.id },
            data: { hitCount: { increment: 1 } },
          })
          .catch(() => {});
        return {
          hit: true as const,
          questionHash,
          answerText: match.answerText,
          isMerchantEdited: match.isMerchantEdited,
          isMerchantApproved: Boolean(match.isMerchantEdited),
          cacheId: match.id,
        };
      }
    } catch {
      // pg_trgm extension may not be enabled yet; fall through to cache miss
    }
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
  scope?: "PRODUCT" | "POLICY" | "GLOBAL";
  usedLivePriceOrStock?: boolean;
  isMerchantApproved?: boolean;
}) {
  if (params.usedLivePriceOrStock) {
    return null;
  }
  if (
    !params.isMerchantApproved &&
    (isDynamicQuery(params.originalQuestion) || isDynamicAnswer(params.answerText))
  ) {
    return null;
  }

  const safeOriginalQuestion = redactPii(params.originalQuestion);
  const existing = await prisma.faqCache.findUnique({
    where: {
      shopId_shopifyProductId_questionHash: {
        shopId: params.shopId,
        shopifyProductId: params.shopifyProductId,
        questionHash: params.questionHash,
      },
    },
  });

  if (existing?.isMerchantEdited || existing?.isPinned) {
    return existing;
  }

  const scope = params.scope ?? "PRODUCT";
  const ttlDays = scope === "POLICY" ? 30 : 14;
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

  const saved = await prisma.faqCache.upsert({
    where: {
      shopId_shopifyProductId_questionHash: {
        shopId: params.shopId,
        shopifyProductId: params.shopifyProductId,
        questionHash: params.questionHash,
      },
    },
    update: {
      answerText: maskPii(params.answerText),
      originalQuestion: maskPii(safeOriginalQuestion),
      scope,
      invalidatedAt: null,
      expiresAt,
    },
    create: {
      shopId: params.shopId,
      shopifyProductId: params.shopifyProductId,
      questionHash: params.questionHash,
      originalQuestion: maskPii(safeOriginalQuestion),
      answerText: maskPii(params.answerText),
      scope,
      expiresAt,
    },
  });

  saveFaqCacheEmbedding(saved.id, normalizeQuestion(params.originalQuestion)).catch(
    () => {},
  );
  return saved;
}

/**
 * Invalidates unpinned cached answers when a product is updated, and flags
 * merchant-pinned rows with `needsReview: true`.
 */
export async function invalidateProductCache(
  shopId: string,
  shopifyProductId: string,
) {
  await prisma.faqCache.updateMany({
    where: {
      shopId,
      shopifyProductId,
      OR: [{ isPinned: true }, { isMerchantEdited: true }],
    },
    data: { needsReview: true },
  });

  return prisma.faqCache.deleteMany({
    where: {
      shopId,
      shopifyProductId,
      isPinned: false,
      isMerchantEdited: false,
    },
  });
}

/**
 * Invalidates unpinned cached answers for a shop (e.g. when policies change),
 * and flags pinned rows with `needsReview: true`.
 */
export async function invalidateShopCache(shopId: string) {
  await prisma.faqCache.updateMany({
    where: {
      shopId,
      OR: [{ isPinned: true }, { isMerchantEdited: true }],
    },
    data: { needsReview: true },
  });

  return prisma.faqCache.deleteMany({
    where: {
      shopId,
      isPinned: false,
      isMerchantEdited: false,
    },
  });
}

/**
 * Nightly TTL sweep: purges expired unpinned cache rows while preserving pinned rows.
 */
export async function purgeExpiredCache() {
  return prisma.faqCache.deleteMany({
    where: {
      isPinned: false,
      isMerchantEdited: false,
      expiresAt: { lt: new Date() },
    },
  });
}
