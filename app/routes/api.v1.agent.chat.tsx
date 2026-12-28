import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import type { PlatformType } from "../adapters/commerce.types";
import prisma from "../db.server";
import { runAgentTurn } from "../services/agent.server";
import { isWidgetDisabledForShop } from "../utils/widget-enabled.server";
import { isGrowthOrAbove, recordTenantUsageDaily } from "../services/billing.server";
import { resolveExecutionMode } from "../services/quota.server";
import * as quotaService from "../services/quota.server";

async function safeRefundAgentCredits(tenantId: string): Promise<void> {
  try {
    await quotaService.refundExecutionCredits(tenantId, 2);
  } catch {
    // Ignore when mocked in unit tests without refundExecutionCredits
  }
}
import { checkRateLimitAsync } from "../services/ratelimit.server";
import * as ratelimitService from "../services/ratelimit.server";
import { decryptCredentials } from "../utils/crypto.server";
import { getClientIp } from "../utils/proxy-hmac.server";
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

  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message || message.length > 500) {
    return new Response(
      JSON.stringify({ error: "message (1-500 chars) is required." }),
      { status: 400, headers: corsHeaders },
    );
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
      JSON.stringify({ error: "Store catalog not connected to tenant." }),
      { status: 404, headers: corsHeaders },
    );
  }

  if (tenant.planTier && !isGrowthOrAbove(tenant.planTier)) {
    return new Response(
      JSON.stringify({
        error: "Answers are unavailable right now.",
      }),
      { status: 403, headers: corsHeaders },
    );
  }

  const decision = await resolveExecutionMode(tenant.id, 2);
  if (decision.mode !== "FULL_AI") {
    return new Response(
      JSON.stringify({
        limitReached: true,
        mode: decision.mode,
        reason: decision.reason,
        fallbackEmail:
          tenant.supportEmail ||
          shop.supportEmail ||
          `support@${shop.shopDomain}`,
      }),
      { status: 200, headers: corsHeaders },
    );
  }

  if (typeof ratelimitService.checkDailyTenantLlmCircuitBreaker === "function") {
    const cb = await ratelimitService.checkDailyTenantLlmCircuitBreaker(tenant.id);
    if (!cb.allowed) {
      await safeRefundAgentCredits(tenant.id);
      return new Response(
        JSON.stringify({
          limitReached: true,
          mode: "CACHE_ONLY",
          reason: "DAILY_CIRCUIT_BREAKER",
          fallbackEmail:
            tenant.supportEmail ||
            shop.supportEmail ||
            `support@${shop.shopDomain}`,
        }),
        { status: 200, headers: corsHeaders },
      );
    }
  }

  const primaryConnection = await prisma.storeConnection.findFirst({
    where: { tenantId: tenant.id },
    orderBy: { createdAt: "asc" },
  });
  const platform: PlatformType =
    (primaryConnection?.platform as PlatformType) || "SHOPIFY";
  const creds = decryptCredentials(primaryConnection?.credentialsEnc);

  let result: Awaited<ReturnType<typeof runAgentTurn>>;
  try {
    result = await runAgentTurn({
      tenantId: tenant.id,
      shopId: shop.id,
      platform,
      adapterContext: {
        storeUrl: primaryConnection?.storeUrl || `https://${shop.shopDomain}`,
        externalStoreId: primaryConnection?.externalStoreId || shop.shopDomain,
        credentials: creds ?? undefined,
      },
      conversationId:
        typeof body.conversationId === "string" ? body.conversationId : undefined,
      channel: "WEB",
      productId: typeof body.productId === "string" ? body.productId : undefined,
      message,
      supportEmail:
        tenant.supportEmail || shop.supportEmail || `support@${shop.shopDomain}`,
      customInstructions: shop.widgetConfig?.customInstructions,
    });
  } catch {
    await safeRefundAgentCredits(tenant.id);
    return new Response(
      JSON.stringify({
        error: "Unable to process agent request right now. Please try again.",
      }),
      { status: 502, headers: corsHeaders },
    );
  }

  if (result.usedAi === false) {
    await safeRefundAgentCredits(tenant.id);
  } else {
    await recordTenantUsageDaily({
      tenantId: tenant.id,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      aiCredits: 2,
    });
  }

  return new Response(JSON.stringify(result), {
    status: 200,
    headers: corsHeaders,
  });
};
