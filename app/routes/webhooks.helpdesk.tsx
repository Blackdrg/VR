import crypto from "node:crypto";
import type { ActionFunctionArgs } from "react-router";
import prisma from "../db.server";
import { maskPii } from "../utils/pii-mask.server";
import { isGrowthOrAbove } from "../services/billing.server";
import { hashQuestion, normalizeQuestion, saveCachedAnswer } from "../services/cache.server";
import { decryptCredentials } from "../utils/crypto.server";
import { redactPii } from "../utils/pii-redact.server";

function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Helpdesk Closed-Ticket Resolution Loop (POST /webhooks/helpdesk?key=pk_live_...).
 * Supports Gorgias, Zendesk, and Freshdesk closed/resolved ticket payloads,
 * redacts PII, and stores a draft FAQ suggestion (`needsReview: true`) in
 * FaqCache + QuestionLog for 1-click merchant approval in app.inbox.tsx.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  const url = new URL(request.url);
  const key = url.searchParams.get("key")?.trim() || "";
  if (!key) {
    return new Response(JSON.stringify({ error: "Missing key parameter" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const tenant = await prisma.tenant.findUnique({
    where: { publishableKey: key },
    include: { shop: true, helpdeskConnection: true },
  });
  if (!tenant?.shop) {
    return new Response(JSON.stringify({ ok: true, skipped: "tenant_not_found" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  const secretHeader =
    request.headers.get("x-gimik-webhook-secret")?.trim() || "";
  const creds = decryptCredentials(tenant.helpdeskConnection?.encryptedCredentials);
  const expectedSecret =
    (typeof creds?.apiKey === "string" && creds.apiKey) ||
    process.env.HELPDESK_WEBHOOK_SECRET ||
    "";

  if (!expectedSecret || !secretHeader || !safeCompare(secretHeader, expectedSecret)) {
    return new Response("Unauthorized", { status: 401 });
  }

  if (!isGrowthOrAbove(tenant.planTier)) {
    return new Response(
      JSON.stringify({ ok: true, skipped: "growth_plan_required" }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  const status = String(body.status || body.ticket_status || "").toLowerCase();
  if (status && status !== "closed" && status !== "resolved" && status !== "solved") {
    return Response.json({ ok: true, skipped: "ticket_not_closed" });
  }

  const rawQuestion = String(body.subject || body.question || "").trim();
  const rawResolution = String(
    body.resolution || body.last_agent_reply || body.comment || "",
  ).trim();

  if (!rawQuestion || !rawResolution) {
    return Response.json({ ok: true, skipped: "missing_resolution" });
  }

  const safeQuestion = redactPii(rawQuestion).slice(0, 500);
  const safeResolution = redactPii(rawResolution).slice(0, 1500);
  const productId = String(body.productId || "STOREWIDE").trim() || "STOREWIDE";
  const questionHash = hashQuestion(normalizeQuestion(safeQuestion));

  await saveCachedAnswer({
    shopId: tenant.shop.id,
    shopifyProductId: productId,
    questionHash,
    originalQuestion: safeQuestion,
    answerText: safeResolution,
    scope: productId === "STOREWIDE" ? "POLICY" : "PRODUCT",
  });

  await prisma.faqCache.updateMany({
    where: {
      shopId: tenant.shop.id,
      shopifyProductId: productId,
      questionHash,
    },
    data: { isPinned: false, needsReview: true },
  });

  const log = await prisma.questionLog.create({
    data: {
      shopId: tenant.shop.id,
      shopifyProductId: productId,
      questionText: maskPii(safeQuestion),
      answerText: maskPii(safeResolution),
      wasCacheHit: false,
      wasFallback: true,
      latencyMs: 0,
    },
  });

  return Response.json({ ok: true, draftLogId: log.id });
};
