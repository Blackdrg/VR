import type { ActionFunctionArgs } from "react-router";
import { withWebhookClaim } from "../utils/webhook-dedup.server";
import db from "../db.server";
import { authenticate } from "../shopify.server";
import { sendEmail } from "../services/email.server";

/**
 * Mandatory Shopify GDPR compliance webhook handler for:
 * - customers/data_request
 * - customers/redact
 * - shop/redact
 */
export function buildCustomerIdentifierVariants(
  email?: string,
  phone?: string,
): string[] {
  const variants = new Set<string>();
  if (typeof email === "string" && email.trim()) {
    const trimmed = email.trim();
    variants.add(trimmed);
    variants.add(trimmed.toLowerCase());
  }
  if (typeof phone === "string" && phone.trim()) {
    const trimmed = phone.trim();
    variants.add(trimmed);
    const digits = trimmed.replace(/\D/g, "");
    if (digits) {
      variants.add(digits);
      variants.add(`+${digits}`);
      if (digits.length > 10) {
        const last10 = digits.slice(-10);
        variants.add(last10);
        variants.add(`+91${last10}`);
        variants.add(`91${last10}`);
      }
    }
  }
  return Array.from(variants);
}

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
  return withWebhookClaim(request, topic, shop, async () => {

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
  } else if (topic === "CUSTOMERS_DATA_REQUEST") {
    const customer = (
      payload as { customer?: { email?: string; phone?: string } } | undefined
    )?.customer;
    const variants = buildCustomerIdentifierVariants(customer?.email, customer?.phone);
    if (variants.length > 0) {
      const shopRecord = await db.shop.findUnique({
        where: { shopDomain: shop },
        select: { tenantId: true, supportEmail: true },
      });
      if (shopRecord?.tenantId) {
        const dueAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
        await db.auditLog.create({
          data: {
            tenantId: shopRecord.tenantId,
            actor: "shopify_compliance_webhook",
            action: "CUSTOMERS_DATA_REQUEST",
            resource: shop,
            metadataJson: JSON.stringify({
              dueAt,
              status: "PENDING",
              customerIdentifiers: variants,
            }),
          },
        });
        if (shopRecord.supportEmail) {
          await sendEmail({
            from: process.env.DIGEST_FROM_EMAIL || "noreply@gimik.ai",
            to: [shopRecord.supportEmail],
            subject: `[Action Required] Customer Data Request for ${shop} (30-day deadline)`,
            text: `A customer data request was received for ${shop}. Please review and export linkable customer data in your admin dashboard before ${dueAt} (30-day deadline). No customer data is included in this email.`,
            html: `<p>A customer data request was received for <strong>${shop}</strong>.</p><p>Please review and export linkable customer data in your admin dashboard before <strong>${dueAt}</strong> (30-day deadline).</p><p>No customer data is included in this email.</p>`,
          }).catch(() => {});
        }
      }
    }
    return new Response(null, { status: 200 });
  } else if (topic === "CUSTOMERS_REDACT") {
    const customer = (
      payload as { customer?: { email?: string; phone?: string } } | undefined
    )?.customer;
    const variants = buildCustomerIdentifierVariants(customer?.email, customer?.phone);
    if (variants.length > 0) {
      const shopRecord = await db.shop.findUnique({
        where: { shopDomain: shop },
        select: { tenantId: true },
      });
      if (shopRecord?.tenantId) {
        await db.conversation.deleteMany({
          where: {
            tenantId: shopRecord.tenantId,
            externalUserId: { in: variants },
          },
        });
        const existingRequests = await db.auditLog.findMany({
          where: {
            tenantId: shopRecord.tenantId,
            action: "CUSTOMERS_DATA_REQUEST",
          },
          select: { id: true, metadataJson: true },
        });
        const matchingIds = existingRequests
          .filter((r) => {
            if (!r.metadataJson) return false;
            return variants.some((v) => r.metadataJson!.includes(v));
          })
          .map((r) => r.id);
        if (matchingIds.length > 0) {
          await db.auditLog.deleteMany({
            where: {
              id: { in: matchingIds },
              tenantId: shopRecord.tenantId,
            },
          });
        }
      }
    }
  }

  return new Response(null, { status: 200 });
  });
};
