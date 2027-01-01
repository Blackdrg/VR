import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { deleteProductFromWebhook } from "../services/sync.server";
import { withWebhookClaim } from "../utils/webhook-dedup.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, payload } = await authenticate.webhook(request);
  return withWebhookClaim(request, topic, shop, async () => {
    console.log(`Received ${topic} webhook for ${shop}`);
    const data = payload as { id?: string | number };
    if (data?.id) {
      await deleteProductFromWebhook(shop, data.id);
    }

    return new Response(null, { status: 200 });
  });
};
