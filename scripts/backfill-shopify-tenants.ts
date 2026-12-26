import crypto from "node:crypto";
import prisma from "../app/db.server";
import { syncShopLauncherMetafields } from "../app/services/sync.server";
import { unauthenticated } from "../app/shopify.server";

function isStandaloneSyntheticDomain(shopDomain: string): boolean {
  return shopDomain.startsWith("standalone-") && shopDomain.endsWith(".local");
}

async function main() {
  const shops = await prisma.shop.findMany({
    where: { tenantId: null },
  });

  const execute = process.argv.includes("--execute");
  let created = 0;
  let metafieldsSynced = 0;

  for (const shop of shops) {
    if (isStandaloneSyntheticDomain(shop.shopDomain)) {
      continue;
    }

    if (!execute) {
      created++;
      continue;
    }

    const tenant = await prisma.tenant.create({
      data: {
        name: shop.shopDomain,
        planTier: shop.planTier === "PAUSED" ? "FREE" : shop.planTier,
        monthlyQuestionCap: shop.monthlyQuestionCap,
        monthlyQuestionsUsed: shop.monthlyQuestionsUsed,
        billingCycleStart: shop.billingCycleStart,
        supportEmail: shop.supportEmail,
        publishableKey: `pk_live_${crypto.randomBytes(16).toString("hex")}`,
        paymentProvider: "SHOPIFY",
        subscriptionStatus: shop.planTier === "PAUSED" ? "PAUSED" : "ACTIVE",
      },
    });

    await prisma.shop.update({
      where: { id: shop.id },
      data: { tenantId: tenant.id },
    });
    created++;

    try {
      const { admin } = await unauthenticated.admin(shop.shopDomain);
      await syncShopLauncherMetafields(admin, shop.shopDomain);
      metafieldsSynced++;
    } catch {
      // Offline session may not exist for uninstalled or inactive shops; safe to skip.
    }
  }

  console.log(
    JSON.stringify({
      mode: execute ? "execute" : "dry-run",
      scanned: shops.length,
      tenantsCreated: created,
      metafieldsSynced,
    }),
  );
}

main()
  .catch((err) => {
    console.error("Backfill failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
