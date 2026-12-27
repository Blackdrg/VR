import prisma from "../db.server";
import { safeFetchPublicUrl } from "./pdp-auditor.server";
import { decryptCredentials } from "../utils/crypto.server";

export type HelpdeskProvider = "GORGIAS" | "ZENDESK" | "FRESHDESK";

export interface HandoffParams {
  tenantId: string;
  conversationId: string;
  shopperEmail: string;
  shopperName?: string;
  reason: string;
  productUrl?: string;
}

interface HelpdeskCreds {
  email?: string;
  apiKey: string;
}

function formatTranscript(
  messages: Array<{ role: string; content: string; createdAt: Date }>,
  meta: { reason: string; productUrl?: string; conversationId: string },
): string {
  const header = [
    `Escalation Reason: ${meta.reason}`,
    `Conversation ID: ${meta.conversationId}`,
    meta.productUrl ? `Product Page: ${meta.productUrl}` : null,
    "--- Transcript ---",
  ]
    .filter(Boolean)
    .join("\n");

  const lines = messages.map(
    (m) => `[${m.createdAt.toISOString()}] ${m.role.toUpperCase()}: ${m.content}`,
  );
  return `${header}\n${lines.join("\n")}`;
}

/**
 * Escalates an AI conversation to Gorgias, Zendesk, or Freshdesk with the
 * full message transcript and pauses AI auto-replies (`status = "HANDED_OFF"`).
 */
export async function escalateConversation(params: HandoffParams) {
  const [conn, conv] = await Promise.all([
    prisma.helpdeskConnection.findUnique({
      where: { tenantId: params.tenantId },
    }),
    prisma.conversation.findUnique({
      where: { id: params.conversationId },
      include: { messages: { orderBy: { createdAt: "asc" }, take: 30 } },
    }),
  ]);

  if (!conv) throw new Error("Conversation not found");
  if (!conn) {
    return { escalated: false as const, reason: "NO_HELPDESK_CONFIGURED" as const };
  }

  const creds = decryptCredentials(
    conn.encryptedCredentials,
  ) as HelpdeskCreds | null;
  if (!creds?.apiKey) {
    throw new Error("Helpdesk credentials could not be decrypted");
  }

  const baseUrl = conn.baseUrl.replace(/\/$/, "");
  const subject = `[AI Handoff] ${params.reason.slice(0, 80)}`;
  const body = formatTranscript(conv.messages, params);

  let externalTicketId: string;

  switch (conn.provider as HelpdeskProvider) {
    case "GORGIAS": {
      const auth = Buffer.from(`${creds.email || ""}:${creds.apiKey}`).toString(
        "base64",
      );
      const res = await safeFetchPublicUrl(
        new URL(`${baseUrl}/api/tickets`),
        {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
        },
        10_000,
        {
          httpsOnly: true,
          method: "POST",
        body: JSON.stringify({
          channel: "api",
          via: "api",
          subject,
          customer: { email: params.shopperEmail, name: params.shopperName },
          messages: [
            {
              channel: "api",
              via: "api",
              from_agent: false,
              body_text: body,
              sender: { email: params.shopperEmail },
            },
          ],
          tags: [{ name: "gimik-ai-handoff" }],
        }),
      });
      if (!res.ok) throw new Error(`Gorgias error ${res.status}`);
      const data = (await res.json()) as { id: number };
      externalTicketId = String(data.id);
      break;
    }

    case "ZENDESK": {
      const auth = Buffer.from(
        `${creds.email || ""}/token:${creds.apiKey}`,
      ).toString("base64");
      const res = await safeFetchPublicUrl(
        new URL(`${baseUrl}/api/v2/tickets.json`),
        {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
        },
        10_000,
        {
          httpsOnly: true,
          method: "POST",
        body: JSON.stringify({
          ticket: {
            subject,
            comment: { body },
            requester: {
              email: params.shopperEmail,
              name: params.shopperName ?? "Shopper",
            },
            tags: ["gimik-ai-handoff"],
          },
        }),
      });
      if (!res.ok) throw new Error(`Zendesk error ${res.status}`);
      const data = (await res.json()) as { ticket: { id: number } };
      externalTicketId = String(data.ticket.id);
      break;
    }

    case "FRESHDESK": {
      const auth = Buffer.from(`${creds.apiKey}:X`).toString("base64");
      const res = await safeFetchPublicUrl(
        new URL(`${baseUrl}/api/v2/tickets`),
        {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
        },
        10_000,
        {
          httpsOnly: true,
          method: "POST",
        body: JSON.stringify({
          subject,
          description: `<pre>${body.replace(/</g, "&lt;")}</pre>`,
          email: params.shopperEmail,
          name: params.shopperName,
          priority: 2,
          status: 2,
          tags: ["gimik-ai-handoff"],
        }),
      });
      if (!res.ok) throw new Error(`Freshdesk error ${res.status}`);
      const data = (await res.json()) as { id: number };
      externalTicketId = String(data.id);
      break;
    }

    default:
      throw new Error(`Unsupported helpdesk provider: ${conn.provider}`);
  }

  await prisma.conversation.update({
    where: { id: params.conversationId },
    data: { status: "HANDED_OFF", externalTicketId },
  });

  return { escalated: true as const, externalTicketId };
}
