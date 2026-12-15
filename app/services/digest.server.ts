import prisma from "../db.server";
import { isStressMockExternal } from "../utils/stress-mock.server";

export interface ShopDigest {
  shopDomain: string;
  supportEmail: string | null;
  answeredCount: number;
  topGaps: string[];
  summaryText: string;
}

/**
 * Builds and sends a weekly digest email for a single shop.
 */
export async function sendWeeklyDigestForShop(shopId: string): Promise<{
  sent: boolean;
  digest: ShopDigest | null;
}> {
  const shop = await prisma.shop.findUnique({
    where: { id: shopId },
    select: { id: true, shopDomain: true, supportEmail: true },
  });
  if (!shop) return { sent: false, digest: null };

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const resendKey = process.env.RESEND_API_KEY;
  const fromEmail =
    process.env.DIGEST_FROM_EMAIL || "digest@faq-objection-buster.app";

  const [answeredCount, gapLogs] = await Promise.all([
    prisma.questionLog.count({
      where: { shopId: shop.id, createdAt: { gte: sevenDaysAgo } },
    }),
    prisma.questionLog.findMany({
      where: {
        shopId: shop.id,
        wasFallback: true,
        createdAt: { gte: sevenDaysAgo },
      },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { questionText: true },
    }),
  ]);

  const topGaps = Array.from(new Set(gapLogs.map((g) => g.questionText))).slice(
    0,
    3,
  );
  const gapsLine = topGaps.length
    ? `Top unanswered gaps:\n- ${topGaps.join("\n- ")}`
    : "Zero unanswered gaps this week!";

  const summaryText = `Your AI widget answered ${answeredCount} questions last week.\n${gapsLine}`;
  const digest: ShopDigest = {
    shopDomain: shop.shopDomain,
    supportEmail: shop.supportEmail,
    answeredCount,
    topGaps,
    summaryText,
  };

  let sent = false;
  if (resendKey && shop.supportEmail) {
    if (isStressMockExternal()) {
      sent = true;
    } else {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [shop.supportEmail],
          subject: `Weekly AI FAQ Digest — ${answeredCount} shopper questions answered`,
          text: `${summaryText}\n\nPin answers anytime in your Shopify Admin → Gimik AI Product FAQ → Q&A Manager.`,
        }),
      });
      if (res.ok) sent = true;
    }
  }

  return { sent, digest };
}

/**
 * Builds and optionally sends a concise Monday digest to paid (PRO / GROWTH)
 * merchants summarizing the past 7 days of Q&A activity and top unanswered gaps.
 */
export async function runWeeklyDigests(): Promise<{
  processed: number;
  sent: number;
  digests: ShopDigest[];
}> {
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const paidShops = await prisma.shop.findMany({
    where: { planTier: "GROWTH" },
    select: { id: true, shopDomain: true, supportEmail: true },
  });

  const resendKey = process.env.RESEND_API_KEY;
  const fromEmail =
    process.env.DIGEST_FROM_EMAIL || "digest@faq-objection-buster.app";

  const digests: ShopDigest[] = [];
  let sent = 0;

  for (const shop of paidShops) {
    const [answeredCount, gapLogs] = await Promise.all([
      prisma.questionLog.count({
        where: { shopId: shop.id, createdAt: { gte: sevenDaysAgo } },
      }),
      prisma.questionLog.findMany({
        where: {
          shopId: shop.id,
          wasFallback: true,
          createdAt: { gte: sevenDaysAgo },
        },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: { questionText: true },
      }),
    ]);

    const topGaps = Array.from(new Set(gapLogs.map((g) => g.questionText))).slice(
      0,
      3,
    );
    const gapsLine = topGaps.length
      ? `Top unanswered gaps:\n- ${topGaps.join("\n- ")}`
      : "Zero unanswered gaps this week!";

    const summaryText = `Your AI widget answered ${answeredCount} questions last week.\n${gapsLine}`;
    digests.push({
      shopDomain: shop.shopDomain,
      supportEmail: shop.supportEmail,
      answeredCount,
      topGaps,
      summaryText,
    });

    if (resendKey && shop.supportEmail) {
      if (isStressMockExternal()) {
        sent += 1;
        continue;
      }
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [shop.supportEmail],
          subject: `Weekly AI FAQ Digest — ${answeredCount} shopper questions answered`,
          text: `${summaryText}\n\nPin answers anytime in your Shopify Admin → Gimik AI Product FAQ → Q&A Manager.`,
        }),
      });
      if (res.ok) {
        sent += 1;
      }
    }
  }

  return { processed: paidShops.length, sent, digests };
}
