import type { ActionFunctionArgs } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import {
  ensureShopRecord,
  resolvePlanFromName,
  updateShopPlanTier,
} from "../services/billing.server";
import { isDuplicateWebhook } from "../utils/webhook-dedup.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, payload, admin } = await authenticate.webhook(request);
  if (await isDuplicateWebhook(request, topic, shop)) {
    return new Response(null, { status: 200 });
  }

  console.log(`Received ${topic} webhook for ${shop}`);

  const subscription = (
    payload as { app_subscription?: { status?: string; name?: string } }
  )?.app_subscription;

  const status = subscription?.status?.toUpperCase();
  const shopRecord = await ensureShopRecord(shop);

  if (status === "ACTIVE") {
    const resolved = resolvePlanFromName(subscription?.name);
    if (resolved && shopRecord.planTier !== resolved) {
      await updateShopPlanTier(shopRecord.id, resolved);
    }
    return new Response(null, { status: 200 });
  }

  if (!admin) {
    await prisma.auditLog.create({
      data: {
        shopId: shopRecord.id,
        tenantId: shopRecord.tenantId ?? null,
        actor: "shopify-webhook",
        action: "SUBSCRIPTION_CHECK_DEFERRED",
        resource: shop,
        metadataJson: JSON.stringify({ status, reason: "no_admin_client" }),
      },
    });
    return new Response(null, { status: 200 });
  }

  // For DECLINED, PENDING, CANCELLED, EXPIRED, etc., confirm current active
  // subscriptions with Shopify before downgrading/pausing.
  try {
      const resp = await admin.graphql(`
        query {
          currentAppInstallation {
            activeSubscriptions {
              id
              name
              status
            }
          }
        }
      `);
      const json = (await resp.json()) as {
        data?: {
          currentAppInstallation?: {
            activeSubscriptions?: Array<{ id: string; name: string; status: string }>;
          };
        };
      };
      const activeSubs =
        json.data?.currentAppInstallation?.activeSubscriptions?.filter(
          (s) => s.status?.toUpperCase() === "ACTIVE",
        ) ?? [];

      if (activeSubs.length > 0) {
        const resolved = resolvePlanFromName(activeSubs[0].name);
        if (resolved && shopRecord.planTier !== resolved) {
          await updateShopPlanTier(shopRecord.id, resolved);
        }
        return new Response(null, { status: 200 });
      }
    } catch (err) {
      console.error("Failed to verify active subscriptions with Shopify", err);
      return new Response(null, { status: 200 });
    }

  if (shopRecord.planTier !== "PAUSED") {
    await updateShopPlanTier(shopRecord.id, "PAUSED");
  }

  return new Response(null, { status: 200 });
};
