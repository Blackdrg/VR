import type { ActionFunctionArgs } from "react-router";
import type { PlatformType } from "../adapters/commerce.types";
import { getCommerceAdapter } from "../adapters/registry";
import prisma from "../db.server";
import { enqueueCloudTask, isCloudTasksConfigured } from "../services/tasks.server";
import { decryptCredentials } from "../utils/crypto.server";
import { verifyInternalOrCronAuth } from "../utils/internal-auth.server";
import { logError } from "../utils/logger.server";
import { isStressMockExternal } from "../utils/stress-mock.server";

/**
 * Scheduled catalog sync for non-webhook platforms (BigCommerce, Custom Feeds, WooCommerce).
 * Invoked via Cloud Scheduler (`POST /cron/catalog-sync`).
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }
  if (!(await verifyInternalOrCronAuth(request))) {
    return new Response("Unauthorized", { status: 401 });
  }

  const useFanOut = isCloudTasksConfigured();
  const BATCH_SIZE = 100;
  const results: Array<{ id: string; platform: string; syncedCount: number; ok: boolean }> = [];
  let enqueued = 0;
  let cursorId: string | undefined;
  let hasMore = true;

  while (hasMore) {
    const connections = await prisma.storeConnection.findMany({
      where: {
        platform: { in: ["BIGCOMMERCE", "CUSTOM_API", "WOOCOMMERCE"] },
      },
      orderBy: { id: "asc" },
      take: BATCH_SIZE,
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
    });

    if (connections.length === 0) break;

    if (useFanOut) {
      for (const conn of connections) {
        await enqueueCloudTask({
          queue: "catalog-sync",
          path: "/internal/tasks/cron-worker",
          payload: { job: "catalog_sync", connectionId: conn.id },
        });
        enqueued += 1;
      }
    } else {
      for (const conn of connections) {
      try {
        const adapter = getCommerceAdapter(conn.platform as PlatformType);
        const creds = decryptCredentials(conn.credentialsEnc) ?? undefined;
        const syncRes = isStressMockExternal()
          ? { syncedCount: 5 }
          : await adapter.syncCatalog({
              storeUrl: conn.storeUrl,
              externalStoreId: conn.externalStoreId,
              credentials: creds,
            });
        await prisma.storeConnection.update({
          where: { id: conn.id },
          data: { lastSyncedAt: new Date() },
        });
        results.push({
          id: conn.id,
          platform: conn.platform,
          syncedCount: syncRes.syncedCount,
          ok: true,
        });
      } catch (err) {
        logError("cron_catalog_sync_failed", err, {
          connectionId: conn.id,
          platform: conn.platform,
        });
        results.push({
          id: conn.id,
          platform: conn.platform,
          syncedCount: 0,
          ok: false,
        });
      }
      }
    }

    hasMore = connections.length === BATCH_SIZE;
    cursorId = connections[connections.length - 1].id;
  }

  if (useFanOut) {
    return Response.json({ ok: true, mode: "fan_out", enqueued });
  }

  return Response.json({
    ok: true,
    processed: results.length,
    results,
  });
};
