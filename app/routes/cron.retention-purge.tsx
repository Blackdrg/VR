import type { ActionFunctionArgs } from "react-router";
import prisma from "../db.server";
import { verifyInternalOrCronAuth } from "../utils/internal-auth.server";
import { processDeferredSubscriptionChecks } from "../services/deferred-billing.server";

/**
 * Nightly GDPR & DPDP Act retention purge (POST /cron/retention-purge).
 * Purges expired shopper logs, ATC beacons, unpinned cache rows, expired
 * AuthSessions/MagicLinkTokens, and resolved DeadLetterJobs (>30d).
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }
  if (!(await verifyInternalOrCronAuth(request))) {
    return new Response("Unauthorized", { status: 401 });
  }

  const tenants = await prisma.tenant.findMany({
    select: {
      id: true,
      retentionDays: true,
      shop: { select: { id: true } },
    },
  });

  let purgedMessages = 0;
  let purgedQuestionLogs = 0;
  let purgedAtc = 0;
  let purgedCache = 0;

  for (const tenant of tenants) {
    const cutoff = new Date(
      Date.now() - (tenant.retentionDays ?? 90) * 86_400_000,
    );

    const msgRes = await prisma.conversationMessage.deleteMany({
      where: { conversation: { tenantId: tenant.id }, createdAt: { lt: cutoff } },
    });
    purgedMessages += msgRes.count;

    if (tenant.shop) {
      const qRes = await prisma.questionLog.deleteMany({
        where: { shopId: tenant.shop.id, createdAt: { lt: cutoff } },
      });
      purgedQuestionLogs += qRes.count;

      const atcRes = await prisma.atcEvent.deleteMany({
        where: { shopId: tenant.shop.id, createdAt: { lt: cutoff } },
      });
      purgedAtc += atcRes.count;

      const cacheRes = await prisma.faqCache.deleteMany({
        where: {
          shopId: tenant.shop.id,
          isPinned: false,
          isMerchantEdited: false,
          expiresAt: { lt: new Date() },
        },
      });
      purgedCache += cacheRes.count;
    }
  }

  const thirtyDaysAgo = new Date(Date.now() - 30 * 86_400_000);
  // [LAWYER] Default 365-day audit log retention; configurable via AUDIT_LOG_RETENTION_DAYS.
  const auditRetentionDays = Math.max(
    1,
    Number(process.env.AUDIT_LOG_RETENTION_DAYS || 365) || 365,
  );
  const auditCutoff = new Date(Date.now() - auditRetentionDays * 86_400_000);

  const [, , , auditRes] = await Promise.all([
    prisma.authSession.deleteMany({ where: { expiresAt: { lt: new Date() } } }),
    prisma.magicLinkToken.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    }),
    prisma.deadLetterJob.deleteMany({
      where: { resolvedAt: { lt: thirtyDaysAgo } },
    }),
    typeof prisma.auditLog?.deleteMany === "function"
      ? prisma.auditLog.deleteMany({
          where: {
            createdAt: { lt: auditCutoff },
            NOT: {
              action: "CUSTOMERS_DATA_REQUEST",
              metadataJson: { contains: '"status":"PENDING"' },
            },
          },
        })
      : Promise.resolve({ count: 0 }),
  ]);

  const deferredBilling = await processDeferredSubscriptionChecks();

  return new Response(
    JSON.stringify({
      ok: true,
      purgedMessages,
      purgedQuestionLogs,
      purgedAtc,
      purgedCache,
      purgedAuditLogs: auditRes.count,
      deferredBilling,
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    },
  );
};
