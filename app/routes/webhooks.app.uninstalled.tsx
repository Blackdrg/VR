import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { FREE_MONTHLY_CAP } from "../services/billing.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic } = await authenticate.webhook(request);

  console.log(`Received ${topic} webhook for ${shop}`);

  // Always delete any remaining sessions and reset plan tier so reinstalls start clean.
  await db.session.deleteMany({ where: { shop } });
  await db.shop.updateMany({
    where: { shopDomain: shop },
    data: {
      planTier: "FREE",
      monthlyQuestionCap: FREE_MONTHLY_CAP,
    },
  });

  return new Response(null, { status: 200 });
};
