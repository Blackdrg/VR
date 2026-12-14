import type { ActionFunctionArgs } from "react-router";
import prisma from "../db.server";
import { purgeExpiredCache } from "../services/cache.server";
import { buildObjectionReport } from "../services/objection-intelligence.server";
import { enqueueCloudTask, isCloudTasksConfigured } from "../services/tasks.server";
import { verifyInternalOrCronAuth } from "../utils/internal-auth.server";

/**
 * Nightly batch endpoint for cross-store Objection Graph clustering & PDP Patch Suggestions.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (!(await verifyInternalOrCronAuth(request))) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (isCloudTasksConfigured()) {
    let enqueued = 0;
    let cursorId: string | undefined;
    let hasMore = true;
    while (hasMore) {
      const shops = await prisma.shop.findMany({
        select: { id: true },
        orderBy: { id: "asc" },
        take: 100,
        ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
      });
      if (shops.length === 0) break;
      for (const s of shops) {
        await enqueueCloudTask({
          queue: "digests-and-crons",
          path: "/internal/tasks/cron-worker",
          payload: { job: "objection_digest", shopId: s.id },
        });
        enqueued += 1;
      }
      hasMore = shops.length === 100;
      cursorId = shops[shops.length - 1].id;
    }
    const purged = await purgeExpiredCache();
    return new Response(
      JSON.stringify({ ok: true, mode: "fan_out", enqueued, purgedExpiredCacheCount: purged.count }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }

  const [report, purged] = await Promise.all([
    buildObjectionReport(),
    purgeExpiredCache(),
  ]);
  return new Response(
    JSON.stringify({ ...report, purgedExpiredCacheCount: purged.count }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    },
  );
};
