import type { ActionFunctionArgs } from "react-router";
import prisma from "../db.server";
import { verifyInternalOrCronAuth } from "../utils/internal-auth.server";

const INPUT_USD_PER_M = 0.1;
const OUTPUT_USD_PER_M = 0.4;
const EMBED_USD_PER_M = 0.02;
const ALERT_RATIO_THRESHOLD = 0.25;

const PLAN_MRR_USD: Record<string, number> = {
  PRO: 29,
  GROWTH: 49,
  ENTERPRISE: 149,
};

/**
 * Daily Slack Margin Watchdog (`POST /cron/margin-watchdog`).
 * Flags any paying tenant whose rolling 30-day estimated LLM spend exceeds 25% of MRR.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }
  if (!(await verifyInternalOrCronAuth(request))) {
    return new Response("Unauthorized", { status: 401 });
  }

  const thirtyDaysAgoStr = new Date(Date.now() - 30 * 86_400_000)
    .toISOString()
    .slice(0, 10);

  const usageByTenant = await prisma.tenantUsageDaily.groupBy({
    by: ["tenantId"],
    where: { day: { gte: thirtyDaysAgoStr } },
    _sum: {
      inputTokens: true,
      outputTokens: true,
      embeddingTokens: true,
      aiCreditsUsed: true,
    },
  });

  const tenants = await prisma.tenant.findMany({
    where: {
      subscriptionStatus: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] },
      planTier: { in: ["PRO", "GROWTH", "ENTERPRISE"] },
    },
    select: { id: true, planTier: true },
  });

  const tenantMap = new Map(tenants.map((t) => [t.id, t]));
  const alerts: string[] = [];

  for (const row of usageByTenant) {
    const tenant = tenantMap.get(row.tenantId);
    if (!tenant) continue;
    const mrr = PLAN_MRR_USD[tenant.planTier] ?? 0;
    if (mrr <= 0) continue;

    const estCostUsd =
      ((row._sum.inputTokens ?? 0) / 1_000_000) * INPUT_USD_PER_M +
      ((row._sum.outputTokens ?? 0) / 1_000_000) * OUTPUT_USD_PER_M +
      ((row._sum.embeddingTokens ?? 0) / 1_000_000) * EMBED_USD_PER_M;

    const ratio = estCostUsd / mrr;
    if (ratio >= ALERT_RATIO_THRESHOLD) {
      alerts.push(
        `• *Tenant \`${row.tenantId}\`* (${tenant.planTier} — $${mrr}/mo): Est. 30d AI spend *$${estCostUsd.toFixed(2)}* (${Math.round(ratio * 100)}% of MRR)`,
      );
    }
  }

  if (alerts.length > 0 && process.env.SLACK_ALERTS_WEBHOOK_URL) {
    await fetch(process.env.SLACK_ALERTS_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: `⚠️ *Gimik Margin Alert — ${alerts.length} tenant(s) above 25% LLM/MRR*\n${alerts.join("\n")}`,
      }),
    }).catch(() => {});
  }

  return new Response(
    JSON.stringify({ checked: usageByTenant.length, alerted: alerts.length }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
};
