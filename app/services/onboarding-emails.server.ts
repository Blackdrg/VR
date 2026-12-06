import prisma from "../db.server";

export type OnboardingEmailDay = 0 | 2 | 5 | 10;

export interface OnboardingEmailPayload {
  tenantId: string;
  to: string;
  day: OnboardingEmailDay;
  subject: string;
  text: string;
}

/**
 * Evaluates tenants created within the last 11 days and builds/sends
 * Day 0, Day 2, Day 5, and Day 10 lifecycle onboarding emails via Resend.
 */
export async function runOnboardingEmailSequence(
  now = new Date(),
): Promise<{ evaluated: number; queued: number; sent: number }> {
  const elevenDaysAgo = new Date(now.getTime() - 11 * 86_400_000);
  const appUrl = (process.env.SHOPIFY_APP_URL || "https://app.gimik.app").replace(
    /\/$/,
    "",
  );
  const resendKey = process.env.RESEND_API_KEY;
  const fromEmail =
    process.env.DIGEST_FROM_EMAIL || "founder@faq-objection-buster.app";

  const tenants = await prisma.tenant.findMany({
    where: {
      createdAt: { gte: elevenDaysAgo },
      supportEmail: { not: null },
      subscriptionStatus: { in: ["TRIALING", "ACTIVE"] },
    },
    select: {
      id: true,
      name: true,
      supportEmail: true,
      hasTestedSandbox: true,
      subscriptionStatus: true,
      createdAt: true,
      shop: {
        select: {
          id: true,
          widgetConfig: { select: { isEnabled: true } },
        },
      },
    },
  });

  const sentLogs = tenants.length
    ? await prisma.auditLog.findMany({
        where: {
          tenantId: { in: tenants.map((t) => t.id) },
          action: "onboarding_email_sent",
        },
        select: { tenantId: true, resource: true },
      })
    : [];
  const sentSet = new Set(
    sentLogs.map((l) => `${l.tenantId}:${l.resource}`),
  );

  const emails: OnboardingEmailPayload[] = [];

  for (const tenant of tenants) {
    if (!tenant.supportEmail) continue;
    const ageDays = Math.floor(
      (now.getTime() - tenant.createdAt.getTime()) / 86_400_000,
    );
    const widgetEnabled = tenant.shop?.widgetConfig?.isEnabled ?? false;

    const alreadySent = (day: OnboardingEmailDay) =>
      sentSet.has(`${tenant.id}:day_${day}`);

    if (ageDays === 0 && !tenant.hasTestedSandbox && !alreadySent(0)) {
      emails.push({
        tenantId: tenant.id,
        to: tenant.supportEmail,
        day: 0,
        subject: "Your Gimik AI widget is ready — 2 min to go live",
        text: `Hi ${tenant.name},\n\nYour product catalog sync has started. Test a grounded AI answer on your own product in AI Sandbox before touching your theme:\n${appUrl}/app/sandbox\n`,
      });
    } else if (ageDays === 2 && !widgetEnabled && !alreadySent(2)) {
      emails.push({
        tenantId: tenant.id,
        to: tenant.supportEmail,
        day: 2,
        subject: "Quick check: need a hand adding Gimik to your product page?",
        text: `Hi ${tenant.name},\n\nYou're 1 click away from going live. Open your dashboard to enable the Theme App Block or copy your Shadow DOM snippet:\n${appUrl}/app\n\nReply to this email if you'd like free 5-minute setup help.\n`,
      });
    } else if (ageDays === 5 && widgetEnabled && tenant.shop && !alreadySent(5)) {
      const [totalQuestions, cacheHits, topGap] = await Promise.all([
        prisma.questionLog.count({ where: { shopId: tenant.shop.id } }),
        prisma.questionLog.count({
          where: { shopId: tenant.shop.id, wasCacheHit: true },
        }),
        prisma.questionLog.findFirst({
          where: { shopId: tenant.shop.id, wasFallback: true },
          orderBy: { createdAt: "desc" },
          select: { questionText: true },
        }),
      ]);
      const hitPct =
        totalQuestions > 0 ? Math.round((cacheHits / totalQuestions) * 100) : 0;

      emails.push({
        tenantId: tenant.id,
        to: tenant.supportEmail,
        day: 5,
        subject: `Here is what shoppers asked on ${tenant.name} this week`,
        text: `Hi ${tenant.name},\n\nThis week Gimik answered ${totalQuestions} shopper questions (${hitPct}% instant cache hit rate).${
          topGap
            ? `\n\nTop unanswered question to pin: "${topGap.questionText}"`
            : ""
        }\n\nManage & pin answers here: ${appUrl}/app/questions\n`,
      });
    } else if (ageDays === 10 && tenant.shop && !alreadySent(10)) {
      const totalQuestions = await prisma.questionLog.count({
        where: { shopId: tenant.shop.id },
      });
      if (totalQuestions >= 15) {
        const atcCount = await prisma.atcEvent.count({
          where: { shopId: tenant.shop.id },
        });
        emails.push({
          tenantId: tenant.id,
          to: tenant.supportEmail,
          day: 10,
          subject: "Quick favour from the builder of Gimik?",
          text: `Hi ${tenant.name},\n\nGimik has already answered ${totalQuestions} shopper questions on your store (and tracked ${atcCount} attributed Add-to-Cart events).\n\nIf it's been helpful so far, would you mind leaving a quick 2-sentence review on the Shopify App Store? Every review helps an indie builder tremendously.\n`,
        });
      }
    }
  }

  let sent = 0;
  if (resendKey) {
    for (const email of emails) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [email.to],
          subject: email.subject,
          text: email.text,
        }),
        signal: AbortSignal.timeout(5000),
      }).catch(() => null);
      if (res?.ok) {
        sent += 1;
        await prisma.auditLog.create({
          data: {
            tenantId: email.tenantId,
            actor: "system:cron",
            action: "onboarding_email_sent",
            resource: `day_${email.day}`,
          },
        });
      }
    }
  }

  return { evaluated: tenants.length, queued: emails.length, sent };
}
