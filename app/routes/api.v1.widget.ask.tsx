import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { generateGroundedAnswer } from "../services/ai.server";
import {
  getPlanEntitlements,
  recordTenantUsageDaily,
} from "../services/billing.server";
import { lookupCachedAnswer, saveCachedAnswer } from "../services/cache.server";
import { resolveExecutionMode } from "../services/quota.server";
import { checkRateLimitAsync } from "../services/ratelimit.server";
import { getClientIp } from "../utils/proxy-hmac.server";
import { redactPii } from "../utils/pii-redact.server";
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

  const auth = await authenticateSdkTenant(request);
  if (!auth.ok) {
    return new Response(JSON.stringify({ error: auth.error }), {
      status: auth.status,
      headers: corsHeaders,
    });
  }

  const rate = await checkRateLimitAsync(getClientIp(request));
  if (!rate.allowed) {
    return new Response(
      JSON.stringify({
        error: "Too many requests. Please wait a minute and try again.",
      }),
      { status: 429, headers: corsHeaders },
    );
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

  if (!rawProductId || !rawQuestion || rawQuestion.length > 200) {
    return new Response(
      JSON.stringify({
        error: "productId and question (<= 200 chars) are required.",
      }),
      { status: 400, headers: corsHeaders },
    );
  }

  const startedAt = Date.now();
  const productId = normalizeProductGid(String(rawProductId));
  const variantId = body.variantId ? String(body.variantId).trim() : null;

  const cacheLookup = await lookupCachedAnswer(
    shop.id,
    productId,
    rawQuestion,
    variantId,
  );
  const product = await prisma.productContext.findUnique({
    where: {
      shopId_shopifyProductId: {
        shopId: shop.id,
        shopifyProductId: productId,
      },
    },
  });

  if (cacheLookup.hit) {
    const log = await prisma.questionLog.create({
      data: {
        shopId: shop.id,
        shopifyProductId: productId,
        productTitle: product?.title ?? null,
        questionText: redactPii(rawQuestion),
        answerText: cacheLookup.answerText,
        wasCacheHit: true,
        wasFallback: false,
        latencyMs: Date.now() - startedAt,
      },
    });

    return new Response(
      JSON.stringify({
        answer: cacheLookup.answerText,
        cached: true,
        logId: log.id,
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

  const entitlements = getPlanEntitlements(tenant.planTier);
  const fallbackEmail =
    tenant.supportEmail || shop.supportEmail || "support@example.com";

  const aiResult = await generateGroundedAnswer({
    question: rawQuestion,
    productTitle: product?.title ?? "This product",
    productDescription: product?.descriptionText ?? "",
    variantsSummary: product?.variantsSummary ?? "",
    tags: product?.tags,
    metafieldsSummary: entitlements.canMetafieldsAndPages
      ? product?.metafieldsSummary
      : null,
    shippingPolicy: shop.policyContext?.shippingPolicy,
    refundPolicy: shop.policyContext?.refundPolicy,
    storePagesContext: entitlements.canMetafieldsAndPages
      ? shop.policyContext?.storePagesContext
      : null,
    customInstructions: entitlements.canCustomInstructions
      ? shop.widgetConfig?.customInstructions
      : null,
    allowMultiLanguage: entitlements.canMultiLanguage,
    supportEmail: fallbackEmail,
  });

  const safeQuestion = redactPii(rawQuestion);
  if (!aiResult.wasFallback) {
    await saveCachedAnswer({
      shopId: shop.id,
      shopifyProductId: productId,
      questionHash: cacheLookup.questionHash,
      originalQuestion: safeQuestion,
      answerText: aiResult.answer,
    });
    await recordTenantUsageDaily({
      tenantId: tenant.id,
      inputTokens: aiResult.inputTokens,
      outputTokens: aiResult.outputTokens,
      aiCredits: 1,
    });
  }

  const log = await prisma.questionLog.create({
    data: {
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
    },
  });

  return new Response(
    JSON.stringify({
      answer: aiResult.answer,
      cached: false,
      wasFallback: aiResult.wasFallback,
      logId: log.id,
    }),
    { status: 200, headers: corsHeaders },
  );
};
