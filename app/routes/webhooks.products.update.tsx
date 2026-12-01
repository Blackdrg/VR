import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { syncProductFromWebhook } from "../services/sync.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, payload } = await authenticate.webhook(request);

  console.log(`Received ${topic} webhook for ${shop}`);
  await syncProductFromWebhook(shop, payload as Record<string, unknown>);

  return new Response(null, { status: 200 });
};
