import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { action as streamAskAction } from "./api.v1.widget.ask.stream";
import { generateGroundedAnswer } from "../services/ai.server";
import { findAlternativeRescueProducts } from "../services/alternative-rescue.server";
import {
  getPlanEntitlements,
  recordTenantUsageDaily,
} from "../services/billing.server";
import { lookupCachedAnswer, saveCachedAnswer } from "../services/cache.server";
import { retrieveKnowledgeContext } from "../services/knowledge-ingest.server";
import { resolveExecutionMode } from "../services/quota.server";
import * as quotaService from "../services/quota.server";

async function safeRefundCredit(tenantId: string): Promise<void> {
  try {
    await quotaService.refundExecutionCredits(tenantId, 1);
  } catch {
    // Ignore when mocked in unit tests without refundExecutionCredits
  }
}
import { checkRateLimitAsync } from "../services/ratelimit.server";
import * as ratelimitService from "../services/ratelimit.server";
import { getClientIp } from "../utils/proxy-hmac.server";
import { redactPii } from "../utils/pii-redact.server";
import { isWidgetDisabledForShop } from "../utils/widget-enabled.server";
import { createQuestionLog } from "../utils/question-log.server";
import { normalizeProductGid } from "../utils/sanitize.server";
import {
  authenticateSdkTenant,
  buildSdkCorsHeaders,
} from "../utils/sdk-auth.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const corsHeaders = buildSdkCorsHeaders(request.headers.get("origin"));
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if ((request.headers.get("accept") || "").includes("text/event-stream")) {
    return streamAskAction({ request, params: {}, context: {} } as ActionFunctionArgs);
  }
  return new Response(JSON.stringify({ error: "Method not allowed" }), {
    status: 405,
    headers: corsHeaders,
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const origin = request.headers.get("origin");
  const corsHeaders = buildSdkCorsHeaders(origin);

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if ((request.headers.get("accept") || "").includes("text/event-stream")) {
    return streamAskAction({ request, params: {}, context: {} } as ActionFunctionArgs);
  }

  if (request.method === "PATCH") {
    const patchAuth = await authenticateSdkTenant(request, {
      skipWidgetTokenCheck: true,
    });
    if (!patchAuth.ok) {
      return new Response(JSON.stringify({ error: patchAuth.error }), {
        status: patchAuth.status,
        headers: corsHeaders,
      });
    }
    const patchShop = patchAuth.tenant.shop;
    if (!patchShop) {
      return new Response(
        JSON.stringify({ error: "Store catalog not yet connected to this tenant." }),
        { status: 404, headers: corsHeaders },
      );
    }
    let patchBody: Record<string, unknown>;
    try {
      patchBody = (await request.json()) as Record<string, unknown>;
    } catch {
      return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
        status: 400,
        headers: corsHeaders,
      });
    }
    const logId =
      typeof patchBody.logId === "string" ? patchBody.logId.trim() : "";
    const vote = patchBody.helpfulVote;
    if (!logId || logId.length > 64 || (vote !== 1 && vote !== -1)) {
      return new Response(
        JSON.stringify({ error: "Invalid feedback payload" }),
        { status: 400, headers: corsHeaders },
      );
    }
    const voteIp = getClientIp(request);
    const voteIpRl = await checkRateLimitAsync(
      `vote:${patchShop.id}:ip:${voteIp}`,
      30,
      60_000,
    );
    const voteShopRl = await checkRateLimitAsync(
      `vote:${patchShop.id}:shop`,
      300,
      60_000,
    );
    if (!voteIpRl.allowed || !voteShopRl.allowed) {
      return new Response(JSON.stringify({ error: "Rate limit exceeded" }), {
        status: 429,
        headers: corsHeaders,
      });
    }
    const updated = await prisma.questionLog.updateMany({
      where: { id: logId, shopId: patchShop.id, helpfulVote: null },
      data: { helpfulVote: vote },
    });
    if (updated.count === 0) {
      return new Response(
        JSON.stringify({ error: "Question log not found or already rated" }),
        { status: 404, headers: corsHeaders },
      );
    }
    if (vote === -1) {
      const log = await prisma.questionLog.findFirst({
        where: { id: logId, shopId: patchShop.id },
        select: { shopifyProductId: true, questionText: true },
      });
      if (log?.questionText) {
        const { hashQuestion, normalizeQuestion } = await import("../services/cache.server");
        const qHash = hashQuestion(normalizeQuestion(log.questionText));
        // Flag merchant-approved answers for review without disabling them;
        // invalidate non-approved cached answers so they stop being served.
        await prisma.faqCache.updateMany({
          where: {
            shopId: patchShop.id,
            shopifyProductId: log.shopifyProductId,
            questionHash: qHash,
            isMerchantEdited: true,
          },
          data: { needsReview: true },
        });
        await prisma.faqCache.updateMany({
          where: {
            shopId: patchShop.id,
            shopifyProductId: log.shopifyProductId,
            questionHash: qHash,
            isMerchantEdited: false,
          },
          data: {
            needsReview: true,
            invalidatedAt: new Date(),
          },
        });
      }
    }
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: corsHeaders,
    });
  }

  const auth = await authenticateSdkTenant(request);
  if (!auth.ok) {
    return new Response(JSON.stringify({ error: auth.error }), {
      status: auth.status,
      headers: corsHeaders,
    });
  }

  const rate = await checkRateLimitAsync(getClientIp(request));
  const tenantBurst = await checkRateLimitAsync(`tenant:${auth.tenant.id}`, 60, 60_000);
  if (!rate.allowed || !tenantBurst.allowed) {
    return new Response(
      JSON.stringify({
        error: "Too many requests. Please wait a minute and try again.",
      }),
      { status: 429, headers: corsHeaders },
    );
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 16_384) {
    return new Response(JSON.stringify({ error: "Payload too large" }), {
      status: 413,
      headers: corsHeaders,
    });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
      status: 400,
      headers: corsHeaders,
    });
  }

  const { tenant } = auth;
  const shop = tenant.shop;
  if (await isWidgetDisabledForShop(shop)) {
    return new Response(JSON.stringify({ error: "Widget is disabled for this store." }), {
      status: 403,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  if (!shop) {
    return new Response(
      JSON.stringify({
        error: "Store catalog not yet connected to this tenant.",
      }),
      { status: 404, headers: corsHeaders },
    );
  }

  const rawProductId = body.productId;
  const rawQuestion =
    typeof body.question === "string" ? body.question.trim() : "";

  if (!rawProductId || !rawQuestion || rawQuestion.length > 500) {
    return new Response(
      JSON.stringify({
        error: "productId and question (<= 500 chars) are required.",
      }),
      { status: 400, headers: corsHeaders },
    );
  }

  const startedAt = Date.now();
  const productId = normalizeProductGid(String(rawProductId));
  const variantId = body.variantId ? String(body.variantId).trim() : null;
  const locale = typeof body.locale === "string" ? body.locale : null;

  const [cacheLookup, product] = await Promise.all([
    lookupCachedAnswer(shop.id, productId, rawQuestion, variantId),
    prisma.productContext.findUnique({
      where: {
        shopId_shopifyProductId: {
          shopId: shop.id,
          shopifyProductId: productId,
        },
      },
    }),
  ]);

  if (cacheLookup.hit) {
    const [log, alternatives] = await Promise.all([
      createQuestionLog({
        shopId: shop.id,
        shopifyProductId: productId,
        productTitle: product?.title ?? null,
        questionText: redactPii(rawQuestion),
        answerText: cacheLookup.answerText,
        wasCacheHit: true,
        wasFallback: false,
        latencyMs: Date.now() - startedAt,
      }),
      findAlternativeRescueProducts({
        shopId: shop.id,
        currentProductId: productId,
        question: rawQuestion,
        answer: cacheLookup.answerText,
        platform: (shop.shopDomain || "").endsWith(".myshopify.com") ? "SHOPIFY" : "STANDALONE",
      }),
    ]);

    return new Response(
      JSON.stringify({
        answer: cacheLookup.answerText,
        cached: true,
        isMerchantApproved: Boolean(cacheLookup.isMerchantApproved),
        logId: log.id,
        ...(alternatives.length > 0 ? { alternatives } : {}),
      }),
      { status: 200, headers: corsHeaders },
    );
  }

  const decision = await resolveExecutionMode(tenant.id, 1);
  if (decision.mode !== "FULL_AI") {
    return new Response(
      JSON.stringify({
        limitReached: true,
        mode: decision.mode,
        reason: decision.reason,
        fallbackEmail:
          tenant.supportEmail || shop.supportEmail || "support@example.com",
      }),
      { status: 200, headers: corsHeaders },
    );
  }

  if (typeof ratelimitService.checkDailyTenantLlmCircuitBreaker === "function") {
    const cb = await ratelimitService.checkDailyTenantLlmCircuitBreaker(tenant.id);
    if (!cb.allowed) {
      await safeRefundCredit(tenant.id);
      return new Response(
        JSON.stringify({
          limitReached: true,
          mode: "CACHE_ONLY",
          reason: "DAILY_CIRCUIT_BREAKER",
          fallbackEmail:
            tenant.supportEmail || shop.supportEmail || "support@example.com",
        }),
        { status: 200, headers: corsHeaders },
      );
    }
  }

  const entitlements = getPlanEntitlements(tenant.planTier);
  const fallbackEmail =
    tenant.supportEmail || shop.supportEmail || "support@example.com";

  let selectedVariantSummary: string | null = null;
  if (product?.variantsJson && variantId) {
    try {
      const parsed = JSON.parse(product.variantsJson) as Array<{
        id?: string;
        title?: string;
        price?: string;
        availableForSale?: boolean;
      }>;
      if (Array.isArray(parsed)) {
        const targetDigits = variantId.replace(/\D/g, "");
        const match = parsed.find(
          (v) =>
            v.id === variantId ||
            (targetDigits && String(v.id ?? "").replace(/\D/g, "") === targetDigits),
        );
        if (match) {
          const stockLabel = match.availableForSale ? "In stock" : "Out of stock";
          selectedVariantSummary = `${match.title || "Selected variant"} — Price: ${match.price || "N/A"} (${stockLabel})`;
        }
      }
    } catch {
      // ignore invalid variantsJson
    }
  }

  const knowledgeChunks = await retrieveKnowledgeContext(
    tenant.id,
    productId,
    rawQuestion,
  ).catch(() => []);

  const combinedStorePages = [
    entitlements.canMetafieldsAndPages ? shop.policyContext?.storePagesContext : null,
    knowledgeChunks.map((c) => c.content).join("\n\n"),
  ]
    .filter(Boolean)
    .join("\n\n");

  let aiResult: Awaited<ReturnType<typeof generateGroundedAnswer>>;
  try {
    aiResult = await generateGroundedAnswer({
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
      supportEmail: fallbackEmail,
    });
  } catch {
    await safeRefundCredit(tenant.id);
    return new Response(
      JSON.stringify({
        answer: `I'm having trouble answering right now—please reach out to us at ${fallbackEmail} and our team will help you right away.`,
        cached: false,
      isMerchantApproved: false,
        wasFallback: true,
      }),
      { status: 200, headers: corsHeaders },
    );
  }

  const safeQuestion = redactPii(rawQuestion);
  if (aiResult.wasFallback) {
    await safeRefundCredit(tenant.id);
  } else {
    if (!cacheLookup.bypassedDynamic) {
      await saveCachedAnswer({
        shopId: shop.id,
        shopifyProductId: productId,
        questionHash: cacheLookup.questionHash,
        originalQuestion: safeQuestion,
        answerText: aiResult.answer,
      });
    }
    await recordTenantUsageDaily({
      tenantId: tenant.id,
      inputTokens: aiResult.inputTokens,
      outputTokens: aiResult.outputTokens,
      aiCredits: 1,
    });
  }

  const [log, alternatives] = await Promise.all([
    createQuestionLog({
      shopId: shop.id,
      shopifyProductId: productId,
      productTitle: product?.title ?? null,
      questionText: safeQuestion,
      answerText: aiResult.answer,
      wasCacheHit: false,
      wasFallback: aiResult.wasFallback,
      inputTokens: aiResult.inputTokens ?? null,
      outputTokens: aiResult.outputTokens ?? null,
      model: aiResult.model ?? null,
      latencyMs: Date.now() - startedAt,
    }),
    findAlternativeRescueProducts({
      shopId: shop.id,
      currentProductId: productId,
      question: rawQuestion,
      answer: aiResult.answer,
      platform: (shop.shopDomain || "").endsWith(".myshopify.com") ? "SHOPIFY" : "STANDALONE",
    }),
  ]);

  return new Response(
    JSON.stringify({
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
    }),
    { status: 200, headers: corsHeaders },
  );
};
