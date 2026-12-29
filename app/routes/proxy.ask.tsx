import type { ActionFunctionArgs } from "react-router";
import prisma from "../db.server";
import { generateGroundedAnswer } from "../services/ai.server";
import { findAlternativeRescueProducts } from "../services/alternative-rescue.server";
import { checkShopQuota, getPlanEntitlements, incrementShopUsage, recordTenantUsageDaily } from "../services/billing.server";
import * as quotaService from "../services/quota.server";
import { lookupCachedAnswer, saveCachedAnswer } from "../services/cache.server";
import { retrieveKnowledgeContext } from "../services/knowledge-ingest.server";
import { checkRateLimitAsync } from "../services/ratelimit.server";
import * as ratelimitService from "../services/ratelimit.server";
import { getClientIp, verifyAppProxyHmac } from "../utils/proxy-hmac.server";
import { redactPii } from "../utils/pii-redact.server";
import { isWidgetDisabledForShop } from "../utils/widget-enabled.server";
import { createQuestionLog } from "../utils/question-log.server";
import { normalizeProductGid } from "../utils/sanitize.server";

function normalizeVariantNumericId(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const digits = String(raw).replace(/\D/g, "");
  return digits || null;
}

function findSelectedVariantSummary(
  variantsJson: string | null | undefined,
  variantId: string | null,
): string | null {
  if (!variantsJson || !variantId) return null;
  try {
    const parsed = JSON.parse(variantsJson) as Array<{
      id?: string;
      title?: string;
      price?: string;
      availableForSale?: boolean;
    }>;
    if (!Array.isArray(parsed)) return null;
    const match = parsed.find(
      (v) => normalizeVariantNumericId(v.id) === variantId,
    );
    if (!match) return null;
    const stockLabel = match.availableForSale ? "In stock" : "Out of stock";
    return `${match.title || "Selected variant"} — Price: ${match.price || "N/A"} (${stockLabel})`;
  } catch {
    return null;
  }
}

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export const action = async ({ request }: ActionFunctionArgs) => {
  const url = new URL(request.url);
  if (!verifyAppProxyHmac(url)) {
    return jsonResponse({ error: "Invalid proxy signature" }, 401);
  }

  const shopDomain = url.searchParams.get("shop");
  if (!shopDomain) {
    return jsonResponse({ error: "Missing shop parameter" }, 400);
  }

  // IP Rate Limit: 10 requests/min + Shop Burst Limit: 60 requests/min
  const ip = getClientIp(request);
  const rate = await checkRateLimitAsync(ip);
  const shopBurst = await checkRateLimitAsync(`shop:${shopDomain}`, 60, 60_000);
  if (!rate.allowed || !shopBurst.allowed) {
    return jsonResponse(
      { error: "Too many requests. Please wait a minute and try again." },
      429,
    );
  }

  let body: Record<string, unknown>;
  try {
    const raw = (await request.text()).trim();
    body = JSON.parse(raw || "{}") as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }

  // Micro-feedback vote update (PATCH /apps/faq-buster/ask)
  if (request.method === "PATCH") {
    const logId = typeof body.logId === "string" ? body.logId.trim() : "";
    const vote = body.helpfulVote;
    if (!logId || logId.length > 64 || (vote !== 1 && vote !== -1)) {
      return jsonResponse({ error: "Invalid feedback payload" }, 400);
    }

    const shop = await prisma.shop.findUnique({ where: { shopDomain } });
    if (!shop) {
      return jsonResponse({ error: "Shop not found" }, 404);
    }

    const voteIp = getClientIp(request);
    const voteIpRl = await checkRateLimitAsync(
      `vote:${shop.id}:ip:${voteIp}`,
      30,
      60_000,
    );
    const voteShopRl = await checkRateLimitAsync(
      `vote:${shop.id}:shop`,
      300,
      60_000,
    );
    if (!voteIpRl.allowed || !voteShopRl.allowed) {
      return jsonResponse({ error: "Rate limit exceeded" }, 429);
    }

    const updated = await prisma.questionLog.updateMany({
      where: { id: logId, shopId: shop.id, helpfulVote: null },
      data: { helpfulVote: vote },
    });

    if (updated.count === 0) {
      return jsonResponse({ error: "Question log not found or already rated" }, 404);
    }

    if (vote === -1) {
      const log = await prisma.questionLog.findFirst({
        where: { id: logId, shopId: shop.id },
        select: { shopifyProductId: true, questionText: true },
      });
      if (log?.questionText) {
        const { hashQuestion, normalizeQuestion } = await import("../services/cache.server");
        const qHash = hashQuestion(normalizeQuestion(log.questionText));
        await prisma.faqCache.updateMany({
          where: { shopId: shop.id, shopifyProductId: log.shopifyProductId, questionHash: qHash, isMerchantEdited: true },
          data: { needsReview: true },
        });
        await prisma.faqCache.updateMany({
          where: { shopId: shop.id, shopifyProductId: log.shopifyProductId, questionHash: qHash, isMerchantEdited: false },
          data: { needsReview: true, invalidatedAt: new Date() },
        });
      }
    }

    return jsonResponse({ ok: true });
  }

  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  // Add-to-Cart conversion attribution beacon
  if (body.action === "atc_attribution") {
    const rawId = body.productId;
    if (!rawId) {
      return jsonResponse({ error: "Missing productId" }, 400);
    }
    const shop = await prisma.shop.findUnique({ where: { shopDomain } });
    if (!shop) {
      return jsonResponse({ error: "Shop not found" }, 404);
    }

    const voteIp = getClientIp(request);
    const voteIpRl = await checkRateLimitAsync(
      `vote:${shop.id}:ip:${voteIp}`,
      30,
      60_000,
    );
    const voteShopRl = await checkRateLimitAsync(
      `vote:${shop.id}:shop`,
      300,
      60_000,
    );
    if (!voteIpRl.allowed || !voteShopRl.allowed) {
      return jsonResponse({ error: "Rate limit exceeded" }, 429);
    }
    if (shop.planTier !== "GROWTH") {
      return jsonResponse({ ok: true, skipped: true });
    }
    const normalizedId = normalizeProductGid(String(rawId));
    const recentLog = await prisma.questionLog.findFirst({
      where: {
        shopId: shop.id,
        shopifyProductId: normalizedId,
        createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      },
      select: { id: true },
    });
    if (!recentLog) {
      return jsonResponse({ ok: true, skipped: true });
    }
    await prisma.atcEvent.create({
      data: {
        shopId: shop.id,
        shopifyProductId: normalizedId,
      },
    });
    return jsonResponse({ ok: true });
  }

  const rawProductId = body.productId;
  const rawQuestion =
    typeof body.question === "string" ? body.question.trim() : "";

  if (!rawProductId || !rawQuestion) {
    return jsonResponse(
      { error: "Both productId and question are required." },
      400,
    );
  }

  if (rawQuestion.length > 500) {
    return jsonResponse(
      { error: "Question must be 500 characters or fewer." },
      400,
    );
  }

  const startedAt = Date.now();
  const quota = await checkShopQuota(shopDomain);
  if (quota.limitReached) {
    return jsonResponse({
      limitReached: true,
      fallbackEmail: quota.fallbackEmail,
    });
  }

  const shop = quota.shop;
  if (await isWidgetDisabledForShop(shop)) {
    return new Response(JSON.stringify({ error: "Widget is disabled for this store." }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    });
  }
  const shopifyProductId = normalizeProductGid(String(rawProductId));
  const selectedVariantId = normalizeVariantNumericId(body.variantId);
  const locale = typeof body.locale === "string" ? body.locale : null;

  // 1. Check Normalized Q&A Cache
  const cacheLookup = await lookupCachedAnswer(
    shop.id,
    shopifyProductId,
    rawQuestion,
    selectedVariantId,
  );

  const product = await prisma.productContext.findUnique({
    where: {
      shopId_shopifyProductId: {
        shopId: shop.id,
        shopifyProductId,
      },
    },
  });

  if (cacheLookup.hit) {
    const latencyMs = Date.now() - startedAt;
    const [log, alternatives] = await Promise.all([
      createQuestionLog({
        shopId: shop.id,
        shopifyProductId,
        productTitle: product?.title ?? null,
        questionText: redactPii(rawQuestion),
        answerText: cacheLookup.answerText,
        wasCacheHit: true,
        wasFallback: false,
        latencyMs,
      }),
      findAlternativeRescueProducts({
        shopId: shop.id,
        currentProductId: shopifyProductId,
        question: rawQuestion,
        answer: cacheLookup.answerText,
      }),
    ]);

    return jsonResponse({
      answer: cacheLookup.answerText,
      cached: true,
      isMerchantApproved: Boolean(cacheLookup.isMerchantApproved),
      logId: log.id,
      ...(alternatives.length > 0 ? { alternatives } : {}),
    });
  }

  // 2. Cache Miss: Atomic credit reservation via resolveExecutionMode when tenantId is present
  let reservedTenantCredit = false;
  if (
    shop.tenantId &&
    typeof prisma.tenant?.findUnique === "function" &&
    typeof quotaService.resolveExecutionMode === "function"
  ) {
    const decision = await quotaService.resolveExecutionMode(shop.tenantId, 1);
    if (decision.mode !== "FULL_AI") {
      return jsonResponse({
        limitReached: true,
        mode: decision.mode,
        reason: decision.reason,
        fallbackEmail: quota.fallbackEmail,
      });
    }
    reservedTenantCredit = true;
  }

  if (
    shop.tenantId &&
    typeof ratelimitService.checkDailyTenantLlmCircuitBreaker === "function"
  ) {
    const cb = await ratelimitService.checkDailyTenantLlmCircuitBreaker(
      shop.tenantId,
    );
    if (!cb.allowed) {
      if (reservedTenantCredit && typeof quotaService.refundExecutionCredits === "function") {
        await quotaService.refundExecutionCredits(shop.tenantId, 1).catch(() => {});
      }
      return jsonResponse({
        limitReached: true,
        reason: "DAILY_CIRCUIT_BREAKER",
        fallbackEmail: quota.fallbackEmail,
      });
    }
  }

  const entitlements = getPlanEntitlements(shop.planTier);
  const selectedVariantSummary = findSelectedVariantSummary(
    product?.variantsJson,
    selectedVariantId,
  );
  const knowledgeChunks = shop.tenantId
    ? await retrieveKnowledgeContext(
        shop.tenantId,
        shopifyProductId,
        rawQuestion,
      ).catch(() => [])
    : [];
  const combinedStorePages = [
    entitlements.canMetafieldsAndPages
      ? shop.policyContext?.storePagesContext
      : null,
    knowledgeChunks.map((c) => c.content).join("\n\n"),
  ]
    .filter(Boolean)
    .join("\n\n");

  const aiResult = await generateGroundedAnswer({
    question: rawQuestion,
    productTitle: product?.title ?? "This product",
    productDescription: product?.descriptionText ?? "",
    variantsSummary: product?.variantsSummary ?? "",
    selectedVariantSummary,
    tags: product?.tags,
    metafieldsSummary: entitlements.canMetafieldsAndPages
      ? product?.metafieldsSummary
      : null,
    shippingPolicy: shop.policyContext?.shippingPolicy,
    refundPolicy: shop.policyContext?.refundPolicy,
    storePagesContext: combinedStorePages || null,
    customInstructions: entitlements.canCustomInstructions
      ? shop.widgetConfig?.customInstructions
      : null,
    allowMultiLanguage: entitlements.canMultiLanguage,
    locale,
    supportEmail: quota.fallbackEmail,
  });

  const safeQuestion = redactPii(rawQuestion);
  if (aiResult.wasFallback) {
    if (reservedTenantCredit && shop.tenantId && typeof quotaService.refundExecutionCredits === "function") {
      await quotaService.refundExecutionCredits(shop.tenantId, 1).catch(() => {});
    }
  } else {
    if (!cacheLookup.bypassedDynamic) {
      await saveCachedAnswer({
        shopId: shop.id,
        shopifyProductId,
        questionHash: cacheLookup.questionHash,
        originalQuestion: safeQuestion,
        answerText: aiResult.answer,
      });
    }
    if (!reservedTenantCredit) {
      await incrementShopUsage(shop.id);
    }
    if (shop.tenantId) {
      await recordTenantUsageDaily({
        tenantId: shop.tenantId,
        inputTokens: aiResult.inputTokens,
        outputTokens: aiResult.outputTokens,
        aiCredits: 1,
      });
    }
  }

  const latencyMs = Date.now() - startedAt;
  const [log, alternatives] = await Promise.all([
    createQuestionLog({
      shopId: shop.id,
      shopifyProductId,
      productTitle: product?.title ?? null,
      questionText: safeQuestion,
      answerText: aiResult.answer,
      wasCacheHit: false,
      wasFallback: aiResult.wasFallback,
      inputTokens: aiResult.inputTokens ?? null,
      outputTokens: aiResult.outputTokens ?? null,
      model: aiResult.model ?? null,
      latencyMs,
    }),
    findAlternativeRescueProducts({
      shopId: shop.id,
      currentProductId: shopifyProductId,
      question: rawQuestion,
      answer: aiResult.answer,
    }),
  ]);

  return jsonResponse({
    answer: aiResult.answer,
    source: (await import("../services/ai.server")).deriveAnswerSource?.(
      rawQuestion,
      Boolean(shop.policyContext?.shippingPolicy || shop.policyContext?.refundPolicy),
      aiResult.wasFallback,
    ) ?? null,
    cached: false,
    isMerchantApproved: false,
    wasFallback: aiResult.wasFallback,
    logId: log.id,
    ...(alternatives.length > 0 ? { alternatives } : {}),
  });
};
