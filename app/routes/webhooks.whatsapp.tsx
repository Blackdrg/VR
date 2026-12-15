import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import {
  WhatsAppChannelAdapter,
  handleInboundCompliance,
  parseWhatsAppWebhook,
  verifyWhatsAppSignature,
} from "../channels/whatsapp.adapter";
import prisma from "../db.server";
import { isGrowthOrAbove, recordTenantUsageDaily } from "../services/billing.server";
import { runAgentTurn } from "../services/agent.server";
import { refundExecutionCredits, resolveExecutionMode } from "../services/quota.server";
import { checkDailyTenantLlmCircuitBreaker } from "../services/ratelimit.server";
import { decryptCredentials } from "../utils/crypto.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");

  const expectedToken = process.env.WHATSAPP_VERIFY_TOKEN || "";
  if (mode === "subscribe" && expectedToken && token === expectedToken) {
    return new Response(challenge || "", { status: 200 });
  }

  return new Response("Forbidden", { status: 403 });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const rawBody = await request.text();
  const sig = request.headers.get("x-hub-signature-256");

  if (!verifyWhatsAppSignature(rawBody, sig)) {
    return new Response("Invalid signature", { status: 401 });
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return new Response("Bad Request", { status: 400 });
  }

  const messages = parseWhatsAppWebhook(payload);
  if (!messages.length) {
    return new Response(JSON.stringify({ ok: true, processed: 0 }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  const url = new URL(request.url);
  const tenantKey = url.searchParams.get("key") || "";
  const phoneNumberId =
    (messages[0]?.metadata?.phoneNumberId as string | undefined) || "";

  let tenant = tenantKey
    ? await prisma.tenant.findUnique({
        where: { publishableKey: tenantKey },
        include: { shop: { include: { widgetConfig: true } } },
      })
    : null;

  let perTenantWaConfig: Record<string, string> = {};
  if (!tenant && phoneNumberId) {
    const conn = await prisma.storeConnection.findUnique({
      where: {
        platform_externalStoreId: {
          platform: "CUSTOM_API",
          externalStoreId: `whatsapp:${phoneNumberId}`,
        },
      },
      include: { tenant: { include: { shop: { include: { widgetConfig: true } } } } },
    });
    if (conn) {
      tenant = conn.tenant;
      const decrypted = decryptCredentials(conn.credentialsEnc);
      if (decrypted?.accessToken) {
        perTenantWaConfig = {
          accessToken: String(decrypted.accessToken),
          phoneNumberId,
        };
      }
    }
  }

  if (!tenant?.shop) {
    return new Response(JSON.stringify({ ok: true, skipped: "tenant_not_found" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (!isGrowthOrAbove(tenant.planTier)) {
    return new Response(
      JSON.stringify({ ok: true, skipped: "growth_plan_required" }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }

  const whatsapp = new WhatsAppChannelAdapter();
  let processed = 0;

  const waConfig = {
    accessToken:
      perTenantWaConfig.accessToken || process.env.WHATSAPP_ACCESS_TOKEN || "",
    phoneNumberId:
      perTenantWaConfig.phoneNumberId ||
      process.env.WHATSAPP_PHONE_NUMBER_ID ||
      "",
  };

  for (const msg of messages) {
    const compliance = await handleInboundCompliance(
      tenant.id,
      msg.externalUserId,
      msg.text,
      waConfig,
    );
    if (!compliance.allowAgent) {
      processed += 1;
      continue;
    }

    const decision = await resolveExecutionMode(tenant.id, 2);
    if (decision.mode !== "FULL_AI") {
      await whatsapp.sendReply(
        msg.externalUserId,
        {
          text: `Our AI assistant has reached its monthly limit. Please reach out to ${
            tenant.supportEmail || tenant.shop.supportEmail || `support@${tenant.shop.shopDomain}`
          }.`,
          checkoutUrl: null,
        },
        perTenantWaConfig,
      );
      processed += 1;
      continue;
    }

    const cb = await checkDailyTenantLlmCircuitBreaker(tenant.id);
    if (!cb.allowed) {
      await refundExecutionCredits(tenant.id, 2);
      processed += 1;
      continue;
    }

    let turn: Awaited<ReturnType<typeof runAgentTurn>>;
    try {
      turn = await runAgentTurn({
        tenantId: tenant.id,
        shopId: tenant.shop.id,
        platform: "SHOPIFY",
        adapterContext: {
          storeUrl: `https://${tenant.shop.shopDomain}`,
          externalStoreId: tenant.shop.shopDomain,
        },
        channel: "WHATSAPP",
        externalUserId: msg.externalUserId,
        message: msg.text,
        supportEmail:
          tenant.supportEmail ||
          tenant.shop.supportEmail ||
          `support@${tenant.shop.shopDomain}`,
        customInstructions: tenant.shop.widgetConfig?.customInstructions,
      });
    } catch (err) {
      await refundExecutionCredits(tenant.id, 2);
      throw err;
    }

    if (turn.usedAi === false) {
      await refundExecutionCredits(tenant.id, 2).catch(() => {});
    } else {
      await recordTenantUsageDaily({
        tenantId: tenant.id,
        aiCredits: 2,
        inputTokens: turn.inputTokens,
        outputTokens: turn.outputTokens,
      }).catch(() => {});
    }

    await whatsapp.sendReply(
      msg.externalUserId,
      { text: turn.reply, checkoutUrl: turn.checkoutUrl },
      perTenantWaConfig,
    );
    processed += 1;
  }

  return new Response(JSON.stringify({ ok: true, processed }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};
