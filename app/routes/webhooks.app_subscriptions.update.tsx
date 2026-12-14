import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import {
  ensureShopRecord,
  resolvePlanFromName,
  updateShopPlanTier,
} from "../services/billing.server";
import { isDuplicateWebhook } from "../utils/webhook-dedup.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, payload } = await authenticate.webhook(request);
  if (await isDuplicateWebhook(request, topic, shop)) {
    return new Response(null, { status: 200 });
  }

  console.log(`Received ${topic} webhook for ${shop}`);

  const subscription = (
    payload as { app_subscription?: { status?: string; name?: string } }
  )?.app_subscription;

  const status = subscription?.status?.toUpperCase();
  const targetTier =
    status === "ACTIVE" ? resolvePlanFromName(subscription?.name) : "PAUSED";

  const shopRecord = await ensureShopRecord(shop);
  if (shopRecord.planTier !== targetTier) {
    await updateShopPlanTier(shopRecord.id, targetTier);
  }

  return new Response(null, { status: 200 });
};
