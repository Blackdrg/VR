import prisma from "../db.server";
import { resolvePlanFromName, updateShopPlanTier } from "./billing.server";

/**
 * Processes SUBSCRIPTION_CHECK_DEFERRED AuditLog entries by querying Shopify
 * GraphQL for active subscriptions and pausing/updating the shop's planTier.
 */
export async function processDeferredSubscriptionChecks(limit = 50): Promise<{
  processed: number;
  paused: number;
  errors: number;
}> {
  if (typeof prisma.auditLog?.findMany !== "function") {
    return { processed: 0, paused: 0, errors: 0 };
  }

  const deferred = await prisma.auditLog.findMany({
    where: { action: "SUBSCRIPTION_CHECK_DEFERRED" },
    orderBy: { createdAt: "asc" },
    take: limit,
  });

  let processed = 0;
  let paused = 0;
  let errors = 0;

  for (const entry of deferred) {
    const shop = entry.resource;
    if (!shop || !entry.shopId) {
      await prisma.auditLog.update({
        where: { id: entry.id },
        data: { action: "SUBSCRIPTION_CHECK_SKIPPED" },
      });
      continue;
    }

    try {
      const { unauthenticated } = await import("../shopify.server");
      const { admin } = await unauthenticated.admin(shop);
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
        if (resolved) {
          await updateShopPlanTier(entry.shopId, resolved);
        }
      } else {
        await updateShopPlanTier(entry.shopId, "PAUSED");
        paused++;
      }

      await prisma.auditLog.update({
        where: { id: entry.id },
        data: { action: "SUBSCRIPTION_CHECK_PROCESSED" },
      });
      processed++;
    } catch {
      errors++;
    }
  }

  return { processed, paused, errors };
}
