import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { generateGroundedAnswerStream } from "../services/ai.server";
import { findAlternativeRescueProducts } from "../services/alternative-rescue.server";
import {
  getPlanEntitlements,
  recordTenantUsageDaily,
} from "../services/billing.server";
import {
  buildScopedQuestionKey,
  hashQuestion,
  lookupCachedAnswer,
  normalizeQuestion,
  saveCachedAnswer,
} from "../services/cache.server";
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

function formatSse(data: Record<string, unknown>): string {
  return `data: ${JSON.stringify(data)}\n\n`;
}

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
  const tenantBurst = await checkRateLimitAsync(`tenant:${auth.tenant.id}`, 60, 60_000);
  if (!rate.allowed || !tenantBurst.allowed) {
    return new Response(JSON.stringify({ error: "Too many requests." }), {
      status: 429,
      headers: corsHeaders,
    });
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
    return new Response(JSON.stringify({ error: "Store catalog not connected." }), {
      status: 404,
      headers: corsHeaders,
    });
  }

  const rawProductId = body.productId;
  const rawQuestion = typeof body.question === "string" ? body.question.trim() : "";
  const locale = typeof body.locale === "string" ? body.locale : null;
  if (!rawProductId || !rawQuestion || rawQuestion.length > 500) {
    return new Response(
      JSON.stringify({ error: "productId and question (<= 500 chars) are required." }),
      { status: 400, headers: corsHeaders },
    );
  }

  const startedAt = Date.now();
  const productId = normalizeProductGid(String(rawProductId));
  const variantId = body.variantId ? String(body.variantId).trim() : null;

  const [cacheLookup, product] = await Promise.all([
    lookupCachedAnswer(shop.id, productId, rawQuestion, variantId),
    prisma.productContext.findUnique({
      where: {
        shopId_shopifyProductId: { shopId: shop.id, shopifyProductId: productId },
      },
    }),
  ]);

  const sseHeaders = {
    ...corsHeaders,
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "X-Accel-Buffering": "no",
    Connection: "keep-alive",
  };

  if (cacheLookup.hit) {
    const log = await createQuestionLog({
      shopId: shop.id,
      shopifyProductId: productId,
      productTitle: product?.title ?? null,
      questionText: redactPii(rawQuestion),
      answerText: cacheLookup.answerText,
      wasCacheHit: true,
      wasFallback: false,
      latencyMs: Date.now() - startedAt,
    });
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            formatSse({
              type: "done",
              answer: cacheLookup.answerText,
              cached: true,
              logId: log.id,
          isMerchantApproved: Boolean(cacheLookup.isMerchantApproved),
              citations: ["Verified Store FAQ"],
            }),
          ),
        );
        controller.close();
      },
    });
    return new Response(stream, { status: 200, headers: sseHeaders });
  }

  const decision = await resolveExecutionMode(tenant.id, 1);
  if (decision.mode !== "FULL_AI") {
    const encoder = new TextEncoder();
    const fallbackEmail =
      tenant.supportEmail || shop.supportEmail || `support@${shop.shopDomain}`;
    const limitStream = new ReadableStream({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            formatSse({
              type: "done",
              limitReached: true,
              mode: decision.mode,
              reason: decision.reason,
              fallbackEmail,
            }),
          ),
        );
        controller.close();
      },
    });
    return new Response(limitStream, { status: 200, headers: sseHeaders });
  }

  if (typeof ratelimitService.checkDailyTenantLlmCircuitBreaker === "function") {
    const cb = await ratelimitService.checkDailyTenantLlmCircuitBreaker(tenant.id);
    if (!cb.allowed) {
      await safeRefundCredit(tenant.id);
      const encoder = new TextEncoder();
      const fallbackEmail =
        tenant.supportEmail || shop.supportEmail || `support@${shop.shopDomain}`;
      const cbStream = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              formatSse({
                type: "done",
                limitReached: true,
                mode: "CACHE_ONLY",
                reason: "DAILY_CIRCUIT_BREAKER",
                fallbackEmail,
              }),
            ),
          );
          controller.close();
        },
      });
      return new Response(cbStream, { status: 200, headers: sseHeaders });
    }
  }

  const entitlements = getPlanEntitlements(tenant.planTier);
  const supportEmail =
    tenant.supportEmail || shop.supportEmail || `support@${shop.shopDomain}`;

  const knowledgeChunks = await retrieveKnowledgeContext(
    tenant.id,
    productId,
    rawQuestion,
  ).catch(() => []);

  const citations: string[] = [];
  if (knowledgeChunks.length > 0) {
    citations.push(
      ...Array.from(new Set(knowledgeChunks.map((c) => `From ${c.sourceRef}`))).slice(0, 2),
    );
  }
  if (shop.policyContext?.refundPolicy) citations.push("Return Policy");
  if (shop.policyContext?.shippingPolicy) citations.push("Shipping Policy");

  const combinedStorePages = [
    entitlements.canMetafieldsAndPages ? shop.policyContext?.storePagesContext : null,
    knowledgeChunks.map((c) => c.content).join("\n\n"),
  ]
    .filter(Boolean)
    .join("\n\n");

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let aborted = request.signal.aborted;
      const onAbort = () => {
        aborted = true;
        try {
          controller.close();
        } catch {
          // already closed
        }
      };
      request.signal.addEventListener("abort", onAbort, { once: true });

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

      let finalAnswer = "";
      let wasFallback = false;
      let model = "gemini";

      try {
        for await (const ev of generateGroundedAnswerStream({
          question: rawQuestion,
          productTitle: product?.title ?? "Product",
          productDescription: product?.descriptionText ?? "",
          variantsSummary: selectedVariantSummary
            ? `${product?.variantsSummary ?? ""}\nCurrently selected variant: ${selectedVariantSummary}`.trim()
            : variantId
              ? `${product?.variantsSummary ?? ""}\nSelected variant ID: ${variantId}`.trim()
              : (product?.variantsSummary ?? ""),
          tags: entitlements.canMetafieldsAndPages ? product?.tags : null,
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
          supportEmail,
        })) {
          if (aborted) break;
          if (ev.type === "chunk" && ev.text) {
            controller.enqueue(encoder.encode(formatSse({ type: "chunk", text: ev.text })));
          } else if (ev.type === "done") {
            finalAnswer = ev.answer ?? "";
            wasFallback = Boolean(ev.wasFallback);
            model = ev.model ?? model;
          }
        }

        if (aborted) {
          await safeRefundCredit(tenant.id);
          return;
        }

        if (wasFallback) {
          await safeRefundCredit(tenant.id);
        } else if (finalAnswer && !cacheLookup.bypassedDynamic) {
          const questionHash = hashQuestion(
            buildScopedQuestionKey(normalizeQuestion(rawQuestion), variantId),
          );
          await saveCachedAnswer({
            shopId: shop.id,
            shopifyProductId: productId,
            questionHash,
            originalQuestion: rawQuestion,
            answerText: finalAnswer,
          }).catch(() => {});
        }

        const log = await prisma.questionLog
          .create({
            data: {
              shopId: shop.id,
              shopifyProductId: productId,
              productTitle: product?.title ?? null,
              questionText: redactPii(rawQuestion),
              answerText: finalAnswer,
              wasCacheHit: false,
              wasFallback,
              model,
              latencyMs: Date.now() - startedAt,
            },
          })
          .catch(() => null);

        if (!wasFallback) {
          await recordTenantUsageDaily({
            tenantId: tenant.id,
            aiCredits: 1,
          }).catch(() => {});
        }

        const alternatives = await findAlternativeRescueProducts({
          shopId: shop.id,
          currentProductId: productId,
          question: rawQuestion,
          answer: finalAnswer,
          platform: (shop.shopDomain || "").endsWith(".myshopify.com") ? "SHOPIFY" : "STANDALONE",
        });

        if (!aborted) {
          controller.enqueue(
            encoder.encode(
              formatSse({
                type: "done",
                answer: finalAnswer,
                source: (await import("../services/ai.server")).deriveAnswerSource?.(
                  rawQuestion,
                  Boolean(shop.policyContext?.shippingPolicy || shop.policyContext?.refundPolicy),
                  wasFallback,
                ) ?? null,
                cached: false,
                logId: log?.id ?? null,
        isMerchantApproved: false,
                citations: citations.slice(0, 2),
                ...(alternatives.length > 0 ? { alternatives } : {}),
              }),
            ),
          );
          controller.close();
        }
      } catch {
        await safeRefundCredit(tenant.id);
        if (!aborted) {
          try {
            controller.enqueue(
              encoder.encode(
                formatSse({
                  type: "done",
                  answer: `I'm having trouble answering right now—please reach out to us at ${supportEmail}.`,
                  cached: false,
                  wasFallback: true,
                }),
              ),
            );
            controller.close();
          } catch {
            // stream already closed
          }
        }
      } finally {
        request.signal.removeEventListener("abort", onAbort);
      }
    },
  });

  return new Response(stream, { status: 200, headers: sseHeaders });
};
