import type { ActionFunctionArgs } from "react-router";
import prisma from "../db.server";
import { invalidateShopCache } from "../services/cache.server";
import { authenticate } from "../shopify.server";
import { isDuplicateWebhook } from "../utils/webhook-dedup.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic } = await authenticate.webhook(request);
  if (await isDuplicateWebhook(request, topic, shop)) {
    return new Response(null, { status: 200 });
  }

  const shopRecord = await prisma.shop.findUnique({
    where: { shopDomain: shop },
    select: { id: true },
  });
  if (shopRecord) {
    await invalidateShopCache(shopRecord.id);
  }

  return new Response(null, { status: 200 });
};
