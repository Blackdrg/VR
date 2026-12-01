import type { ActionFunctionArgs } from "react-router";
import db from "../db.server";
import { authenticate } from "../shopify.server";

/**
 * Mandatory Shopify GDPR compliance webhook handler for:
 * - customers/data_request
 * - customers/redact
 * - shop/redact
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic } = await authenticate.webhook(request);

  console.log(`Received compliance webhook ${topic} for ${shop}`);

  if (topic === "SHOP_REDACT") {
    await db.shop.deleteMany({ where: { shopDomain: shop } });
    await db.session.deleteMany({ where: { shop } });
  }

  // Shoppers ask questions anonymously without storing PII, so
  // CUSTOMERS_DATA_REQUEST and CUSTOMERS_REDACT require no personal data deletion.
  return new Response(null, { status: 200 });
};
