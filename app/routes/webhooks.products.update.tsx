import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { syncProductFromWebhook } from "../services/sync.server";
import { withWebhookClaim } from "../utils/webhook-dedup.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, payload } = await authenticate.webhook(request);
  return withWebhookClaim(request, topic, shop, async () => {
    console.log(`Received ${topic} webhook for ${shop}`);
    await syncProductFromWebhook(shop, payload as Record<string, unknown>);

    return new Response(null, { status: 200 });
  });
};
