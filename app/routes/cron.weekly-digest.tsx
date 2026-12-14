import type { ActionFunctionArgs } from "react-router";
import prisma from "../db.server";
import { runWeeklyDigests } from "../services/digest.server";
import { enqueueCloudTask, isCloudTasksConfigured } from "../services/tasks.server";
import { verifyInternalOrCronAuth } from "../utils/internal-auth.server";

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
          payload: { job: "weekly_digest", shopId: s.id },
        });
        enqueued += 1;
      }
      hasMore = shops.length === 100;
      cursorId = shops[shops.length - 1].id;
    }
    return new Response(JSON.stringify({ ok: true, mode: "fan_out", enqueued }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  const result = await runWeeklyDigests();
  return new Response(JSON.stringify(result), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};
