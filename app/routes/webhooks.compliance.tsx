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
  let shop: string;
  let topic: string;
  let payload: unknown;
  try {
    ({ shop, topic, payload } = await authenticate.webhook(request));
  } catch (err) {
    if (err instanceof Response) {
      return new Response("Unauthorized", { status: 401 });
    }
    return new Response("Unauthorized", { status: 401 });
  }

  console.log(`Received compliance webhook ${topic} for ${shop}`);

  if (topic === "SHOP_REDACT") {
    const shopRecord = await db.shop.findUnique({
      where: { shopDomain: shop },
      select: { id: true, tenantId: true },
    });
    if (shopRecord) {
      await db.auditLog.deleteMany({
        where: {
          OR: [
            { shopId: shopRecord.id },
            ...(shopRecord.tenantId ? [{ tenantId: shopRecord.tenantId }] : []),
          ],
        },
      });
    }
    await db.shop.deleteMany({ where: { shopDomain: shop } });
    await db.session.deleteMany({ where: { shop } });
    if (shopRecord?.tenantId) {
      await db.tenant.deleteMany({ where: { id: shopRecord.tenantId } });
    }
  } else if (topic === "CUSTOMERS_REDACT") {
    const customer = (
      payload as { customer?: { email?: string; phone?: string } } | undefined
    )?.customer;
    const identifiers = [customer?.phone, customer?.email].filter(
      (v): v is string => typeof v === "string" && v.trim().length > 0,
    );
    if (identifiers.length > 0) {
      const shopRecord = await db.shop.findUnique({
        where: { shopDomain: shop },
        select: { tenantId: true },
      });
      if (shopRecord?.tenantId) {
        await db.conversation.deleteMany({
          where: {
            tenantId: shopRecord.tenantId,
            externalUserId: { in: identifiers },
          },
        });
      }
    }
  }

  return new Response(null, { status: 200 });
};
