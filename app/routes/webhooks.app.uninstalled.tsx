import type { ActionFunctionArgs } from "react-router";
import db from "../db.server";
import {
  FREE_MONTHLY_CAP,
  cancelExternalSubscriptionIfAny,
} from "../services/billing.server";
import { authenticate } from "../shopify.server";
import { recordAuditLog } from "../utils/audit.server";
import { isDuplicateWebhook } from "../utils/webhook-dedup.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic } = await authenticate.webhook(request);
  if (await isDuplicateWebhook(request, topic, shop)) {
    return new Response(null, { status: 200 });
  }

  const shopRecord = await db.shop.findUnique({
    where: { shopDomain: shop },
    select: { id: true, tenantId: true },
  });

  await db.$transaction(async (tx) => {
    // 1. Wipe OAuth sessions so no stale API calls fire
    await tx.session.deleteMany({ where: { shop } });

    if (shopRecord) {
      // 2. Soft-disconnect shop & disable storefront widget while preserving config for 48h reinstalls
      await tx.shop.update({
        where: { id: shopRecord.id },
        data: {
          planTier: "FREE",
          monthlyQuestionCap: FREE_MONTHLY_CAP,
          syncStatus: "IDLE",
        },
      });
      await tx.widgetConfig.updateMany({
        where: { shopId: shopRecord.id },
        data: { isEnabled: false },
      });

      if (shopRecord.tenantId) {
        await tx.storeConnection.updateMany({
          where: { tenantId: shopRecord.tenantId, platform: "SHOPIFY" },
          data: { credentialsEnc: null, syncStatus: "IDLE" },
        });
        await tx.tenant.update({
          where: { id: shopRecord.tenantId },
          data: {
            planTier: "FREE",
            monthlyQuestionCap: FREE_MONTHLY_CAP,
            subscriptionStatus: "CANCELED",
          },
        });
      }
    }
  });

  if (shopRecord) {
    await recordAuditLog({
      shopId: shopRecord.id,
      tenantId: shopRecord.tenantId,
      actor: "shopify_webhook",
      action: "APP_UNINSTALLED",
      resource: `Shop:${shop}`,
      metadata: { shopDomain: shop },
    });
    if (shopRecord.tenantId) {
      await cancelExternalSubscriptionIfAny(shopRecord.tenantId).catch(
        () => null,
      );
    }
  }

  return new Response(null, { status: 200 });
};
