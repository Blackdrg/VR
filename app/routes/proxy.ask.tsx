import type { ActionFunctionArgs } from "react-router";
import prisma from "../db.server";
import { generateGroundedAnswer } from "../services/ai.server";
import { checkShopQuota, incrementShopUsage } from "../services/billing.server";
import { lookupCachedAnswer, saveCachedAnswer } from "../services/cache.server";
import { checkRateLimitAsync } from "../services/ratelimit.server";
import { getClientIp, verifyAppProxyHmac } from "../utils/proxy-hmac.server";
import { normalizeProductGid } from "../utils/sanitize.server";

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

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }

  // Micro-feedback vote update (PATCH /apps/faq-buster/ask)
  if (request.method === "PATCH") {
    const logId = typeof body.logId === "string" ? body.logId : "";
    const vote = body.helpfulVote;
    if (!logId || (vote !== 1 && vote !== -1)) {
      return jsonResponse({ error: "Invalid feedback payload" }, 400);
    }

    const shop = await prisma.shop.findUnique({ where: { shopDomain } });
    if (!shop) {
      return jsonResponse({ error: "Shop not found" }, 404);
    }

    await prisma.questionLog.updateMany({
      where: { id: logId, shopId: shop.id },
      data: { helpfulVote: vote },
    });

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
    await prisma.atcEvent.create({
      data: {
        shopId: shop.id,
        shopifyProductId: normalizeProductGid(String(rawId)),
      },
    });
    return jsonResponse({ ok: true });
  }

  // IP Rate Limit: 10 questions/min (distributed via Upstash when configured)
  const ip = getClientIp(request);
  const rate = await checkRateLimitAsync(ip);
  if (!rate.allowed) {
    return jsonResponse(
      { error: "Too many questions. Please wait a minute and try again." },
      429,
    );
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

  if (rawQuestion.length > 200) {
    return jsonResponse(
      { error: "Question must be 200 characters or fewer." },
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
  const shopifyProductId = normalizeProductGid(String(rawProductId));

  // 1. Check Normalized Q&A Cache
  const cacheLookup = await lookupCachedAnswer(
    shop.id,
    shopifyProductId,
    rawQuestion,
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
    const log = await prisma.questionLog.create({
      data: {
        shopId: shop.id,
        shopifyProductId,
        productTitle: product?.title ?? null,
        questionText: rawQuestion,
        answerText: cacheLookup.answerText,
        wasCacheHit: true,
        wasFallback: false,
        latencyMs,
      },
    });

    return jsonResponse({
      answer: cacheLookup.answerText,
      cached: true,
      logId: log.id,
    });
  }

  // 2. Cache Miss: Assemble context and invoke Gemini Flash-Lite
  const aiResult = await generateGroundedAnswer({
    question: rawQuestion,
    productTitle: product?.title ?? "This product",
    productDescription: product?.descriptionText ?? "",
    variantsSummary: product?.variantsSummary ?? "",
    tags: product?.tags,
    metafieldsSummary: product?.metafieldsSummary,
    shippingPolicy: shop.policyContext?.shippingPolicy,
    refundPolicy: shop.policyContext?.refundPolicy,
    storePagesContext: shop.policyContext?.storePagesContext,
    customInstructions: shop.widgetConfig?.customInstructions,
    supportEmail: quota.fallbackEmail,
  });

  if (!aiResult.wasFallback) {
    await saveCachedAnswer({
      shopId: shop.id,
      shopifyProductId,
      questionHash: cacheLookup.questionHash,
      originalQuestion: rawQuestion,
      answerText: aiResult.answer,
    });
  }

  await incrementShopUsage(shop.id);

  const latencyMs = Date.now() - startedAt;
  const log = await prisma.questionLog.create({
    data: {
      shopId: shop.id,
      shopifyProductId,
      productTitle: product?.title ?? null,
      questionText: rawQuestion,
      answerText: aiResult.answer,
      wasCacheHit: false,
      wasFallback: aiResult.wasFallback,
      latencyMs,
    },
  });

  return jsonResponse({
    answer: aiResult.answer,
    cached: false,
    wasFallback: aiResult.wasFallback,
    logId: log.id,
  });
};
