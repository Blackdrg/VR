import type { ActionFunctionArgs } from "react-router";
import type { PlatformType } from "../adapters/commerce.types";
import { getCommerceAdapter } from "../adapters/registry";
import prisma from "../db.server";
import { generateGroundedAnswer } from "../services/ai.server";
import { hashQuestion, normalizeQuestion, saveCachedAnswer } from "../services/cache.server";
import { buildObjectionReport } from "../services/objection-intelligence.server";
import { sendWeeklyDigestForShop } from "../services/digest.server";
import { decryptCredentials } from "../utils/crypto.server";
import { verifyInternalOrCronAuth } from "../utils/internal-auth.server";
import { getRequestId, logError } from "../utils/logger.server";
import { isStressMockExternal } from "../utils/stress-mock.server";

/**
 * Unified Cloud Tasks worker for fanned-out cron jobs & post-sync cache warming.
 * Endpoint: POST /internal/tasks/cron-worker
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }
  if (!(await verifyInternalOrCronAuth(request))) {
    return new Response("Unauthorized", { status: 401 });
  }

  const requestId = getRequestId(request);
  let body: {
    job?: "catalog_sync" | "weekly_digest" | "objection_digest" | "cache_warm";
    connectionId?: string;
    shopId?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "Invalid JSON" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    if (body.job === "catalog_sync" && body.connectionId) {
      const conn = await prisma.storeConnection.findUnique({
        where: { id: body.connectionId },
      });
      if (!conn) {
        return Response.json({ ok: true, skipped: "connection_not_found" });
      }
      const adapter = getCommerceAdapter(conn.platform as PlatformType);
      const creds = decryptCredentials(conn.credentialsEnc) ?? undefined;
      const syncRes = isStressMockExternal()
        ? { syncedCount: 5 }
        : await adapter.syncCatalog({
            storeUrl: conn.storeUrl,
            externalStoreId: conn.externalStoreId,
            credentials: creds,
          });
      await prisma.storeConnection.update({
        where: { id: conn.id },
        data: { lastSyncedAt: new Date() },
      });
      return Response.json({ ok: true, syncedCount: syncRes.syncedCount });
    }

    if (body.job === "objection_digest" && body.shopId) {
      const report = await buildObjectionReport(body.shopId, 14);
      return Response.json({ ok: true, clusters: report.clusters.length });
    }

    if (body.job === "weekly_digest" && body.shopId) {
      const result = await sendWeeklyDigestForShop(body.shopId);
      return Response.json({ ok: true, sent: result.sent });
    }

    if (body.job === "cache_warm" && body.shopId) {
      const shop = await prisma.shop.findUnique({
        where: { id: body.shopId },
        include: { policyContext: true, widgetConfig: true },
      });
      if (!shop) return Response.json({ ok: true, skipped: "shop_not_found" });

      const topProducts = await prisma.productContext.findMany({
        where: { shopId: shop.id },
        take: 5,
      });
      const baselineQuestions = [
        "How long does shipping take?",
        "What is the return policy?",
      ];
      let warmed = 0;
      for (const product of topProducts) {
        for (const q of baselineQuestions) {
          const res = await generateGroundedAnswer({
            question: q,
            productTitle: product.title,
            productDescription: product.descriptionText,
            variantsSummary: product.variantsSummary,
            shippingPolicy: shop.policyContext?.shippingPolicy,
            refundPolicy: shop.policyContext?.refundPolicy,
            supportEmail: shop.supportEmail || `support@${shop.shopDomain}`,
          });
          if (!res.wasFallback) {
            await saveCachedAnswer({
              shopId: shop.id,
              shopifyProductId: product.shopifyProductId,
              questionHash: hashQuestion(normalizeQuestion(q)),
              originalQuestion: q,
              answerText: res.answer,
            });
            warmed += 1;
          }
        }
      }
      return Response.json({ ok: true, warmed });
    }

    return Response.json({ ok: false, error: "Unsupported job" }, { status: 400 });
  } catch (err) {
    logError("cron_worker_failed", err, { requestId, job: body.job });
    return new Response("Internal Error", { status: 503 });
  }
};
