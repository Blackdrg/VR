import crypto from "node:crypto";
import prisma from "../db.server";
import type {
  ChannelAdapter,
  InboundChannelMessage,
  OutboundChannelPayload,
} from "./channel.types";

export function getMetaGraphApiVersion(): string {
  return process.env.META_GRAPH_API_VERSION || "v27.0";
}
const WINDOW_MS = 24 * 60 * 60 * 1000;
const OPT_OUT_KEYWORDS = new Set(["STOP", "UNSUBSCRIBE", "CANCEL", "END", "QUIT"]);
const OPT_IN_KEYWORDS = new Set(["START", "SUBSCRIBE", "RESUME"]);

export interface WaConfig {
  phoneNumberId: string;
  accessToken: string;
}

async function sendMetaPayload(
  config: WaConfig,
  payload: Record<string, unknown>,
) {
  const res = await fetch(
    `https://graph.facebook.com/${getMetaGraphApiVersion()}/${encodeURIComponent(config.phoneNumberId)}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ messaging_product: "whatsapp", ...payload }),
    },
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`WhatsApp Cloud API ${res.status}: ${errText}`);
  }
  return res.json();
}

/**
 * Enforces WhatsApp STOP/START opt-out compliance and updates `lastInboundAt`
 * for Meta's 24-hour customer service window.
 */
export async function handleInboundCompliance(
  tenantId: string,
  waId: string,
  textBody: string,
  config: WaConfig,
): Promise<{ allowAgent: boolean }> {
  const normalized = textBody.trim().toUpperCase();

  if (OPT_OUT_KEYWORDS.has(normalized)) {
    await prisma.whatsAppContact.upsert({
      where: { tenantId_waId: { tenantId, waId } },
      create: { tenantId, waId, optedOut: true, lastInboundAt: new Date() },
      update: { optedOut: true, lastInboundAt: new Date() },
    });
    if (config.accessToken && config.phoneNumberId) {
      await sendMetaPayload(config, {
        to: waId,
        type: "text",
        text: {
          body: "You've been unsubscribed from store messages. Reply START anytime to resume.",
        },
      });
    }
    return { allowAgent: false };
  }

  const isOptIn = OPT_IN_KEYWORDS.has(normalized);
  const contact = await prisma.whatsAppContact.upsert({
    where: { tenantId_waId: { tenantId, waId } },
    create: { tenantId, waId, optedOut: false, lastInboundAt: new Date() },
    update: {
      lastInboundAt: new Date(),
      ...(isOptIn ? { optedOut: false } : {}),
    },
  });

  if (contact.optedOut) return { allowAgent: false };
  return { allowAgent: true };
}

export async function isWithin24hWindow(
  tenantId: string,
  waId: string,
): Promise<boolean> {
  const contact = await prisma.whatsAppContact.findUnique({
    where: { tenantId_waId: { tenantId, waId } },
    select: { lastInboundAt: true, optedOut: true },
  });
  if (!contact || contact.optedOut || !contact.lastInboundAt) return false;
  return Date.now() - contact.lastInboundAt.getTime() < WINDOW_MS;
}

export async function sendCheckoutReply(params: {
  tenantId: string;
  waId: string;
  config: WaConfig;
  bodyText: string;
  checkoutUrl: string;
  buttonText?: string;
  fallbackTemplateName?: string;
}) {
  const inWindow = await isWithin24hWindow(params.tenantId, params.waId);

  if (!inWindow) {
    if (!params.fallbackTemplateName) {
      return { skipped: true as const, reason: "OUTSIDE_24H_WINDOW" as const };
    }
    return sendMetaPayload(params.config, {
      to: params.waId,
      type: "template",
      template: {
        name: params.fallbackTemplateName,
        language: { code: "en" },
        components: [
          {
            type: "body",
            parameters: [{ type: "text", text: params.bodyText.slice(0, 100) }],
          },
        ],
      },
    });
  }

  return sendMetaPayload(params.config, {
    to: params.waId,
    type: "interactive",
    interactive: {
      type: "cta_url",
      body: { text: params.bodyText },
      footer: { text: "Reply STOP to opt out" },
      action: {
        name: "cta_url",
        parameters: {
          display_text: params.buttonText ?? "Complete Checkout",
          url: params.checkoutUrl,
        },
      },
    },
  });
}

export async function sendVariantButtons(params: {
  tenantId: string;
  waId: string;
  config: WaConfig;
  prompt: string;
  variants: Array<{ id: string; title: string }>;
}) {
  if (!(await isWithin24hWindow(params.tenantId, params.waId))) return;

  return sendMetaPayload(params.config, {
    to: params.waId,
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: params.prompt },
      action: {
        buttons: params.variants.slice(0, 3).map((v) => ({
          type: "reply",
          reply: { id: v.id, title: v.title.slice(0, 20) },
        })),
      },
    },
  });
}

/**
 * Verifies Meta WhatsApp Cloud API `X-Hub-Signature-256` header.
 */
export function verifyWhatsAppSignature(
  rawBody: string,
  signatureHeader: string | null,
  appSecret = process.env.WHATSAPP_APP_SECRET || "",
): boolean {
  if (!appSecret || !signatureHeader) return false;
  const expected =
    "sha256=" +
    crypto.createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");

  const a = Buffer.from(signatureHeader, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Extracts normalized inbound text or native WhatsApp order cart messages
 * from a Meta Cloud API webhook payload.
 */
export function parseWhatsAppWebhook(
  payload: Record<string, unknown>,
): InboundChannelMessage[] {
  const results: InboundChannelMessage[] = [];
  const entries = Array.isArray(payload.entry) ? payload.entry : [];

  for (const entry of entries) {
    const changes = Array.isArray((entry as Record<string, unknown>).changes)
      ? ((entry as Record<string, unknown>).changes as Array<Record<string, unknown>>)
      : [];

    for (const change of changes) {
      const value = change.value as Record<string, unknown> | undefined;
      const meta = value?.metadata as Record<string, unknown> | undefined;
      const phoneNumberId = meta?.phone_number_id
        ? String(meta.phone_number_id)
        : undefined;
      const messages = Array.isArray(value?.messages)
        ? (value?.messages as Array<Record<string, unknown>>)
        : [];

      for (const msg of messages) {
        const from = String(msg.from || "");
        if (!from) continue;

        if (msg.type === "text") {
          const textBody = String(
            (msg.text as Record<string, unknown> | undefined)?.body || "",
          ).trim();
          if (textBody) {
            results.push({
              channel: "WHATSAPP",
              externalUserId: from,
              text: textBody,
              metadata: phoneNumberId ? { phoneNumberId } : undefined,
            });
          }
        } else if (msg.type === "order") {
          const order = msg.order as Record<string, unknown> | undefined;
          const items = Array.isArray(order?.product_items)
            ? order?.product_items
            : [];
          results.push({
            channel: "WHATSAPP",
            externalUserId: from,
            text: `WhatsApp native order received with ${items.length} item(s).`,
            metadata: { order, ...(phoneNumberId ? { phoneNumberId } : {}) },
          });
        }
      }
    }
  }

  return results;
}

export class WhatsAppChannelAdapter implements ChannelAdapter {
  readonly channel = "WHATSAPP" as const;

  async sendReply(
    recipientId: string,
    payload: OutboundChannelPayload,
    config: Record<string, string>,
  ): Promise<{ sent: boolean }> {
    const accessToken =
      config.accessToken || process.env.WHATSAPP_ACCESS_TOKEN || "";
    const phoneNumberId =
      config.phoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID || "";
    if (!accessToken || !phoneNumberId) {
      return { sent: false };
    }

    const body = payload.checkoutUrl
      ? {
          messaging_product: "whatsapp",
          to: recipientId,
          type: "interactive",
          interactive: {
            type: "cta_url",
            body: { text: payload.text },
            action: {
              name: "cta_url",
              parameters: {
                display_text: "Complete Checkout",
                url: payload.checkoutUrl,
              },
            },
          },
        }
      : {
          messaging_product: "whatsapp",
          to: recipientId,
          type: "text",
          text: { body: payload.text },
        };

    const res = await fetch(
      `https://graph.facebook.com/${getMetaGraphApiVersion()}/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );

    return { sent: res.ok };
  }
}
