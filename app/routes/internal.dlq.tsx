import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import type { PlatformType } from "../adapters/commerce.types";
import { upsertNormalizedProducts } from "../adapters/catalog-store.server";
import { getCommerceAdapter } from "../adapters/registry";
import prisma from "../db.server";
import { verifyInternalOrCronAuth } from "../utils/internal-auth.server";
import { logError } from "../utils/logger.server";

/**
 * Internal Dead-Letter Queue (DLQ) inspection & replay endpoint (`/internal/dlq`).
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  if (!(await verifyInternalOrCronAuth(request))) {
    return new Response("Unauthorized", { status: 401 });
  }

  const jobs = await prisma.deadLetterJob.findMany({
    where: { resolvedAt: null },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return Response.json({ count: jobs.length, jobs });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }
  if (!(await verifyInternalOrCronAuth(request))) {
    return new Response("Unauthorized", { status: 401 });
  }

  let body: { id?: string } = {};
  try {
    body = (await request.json()) as { id?: string };
  } catch {
    // replay all unresolved if no specific id
  }

  const jobs = await prisma.deadLetterJob.findMany({
    where: {
      resolvedAt: null,
      ...(body.id ? { id: body.id } : {}),
    },
    take: 25,
  });

  const replayed: Array<{ id: string; ok: boolean; error?: string }> = [];

  for (const job of jobs) {
    try {
      const payload = (job.payload ?? {}) as {
        shopId?: string;
        platform?: PlatformType;
        body?: Record<string, unknown>;
      };
      if (!payload.shopId || !payload.platform || !payload.body) {
        replayed.push({
          id: job.id,
          ok: false,
          error: "Unsupported DLQ payload (missing shopId, platform, or body)",
        });
        continue;
      }
      const adapter = getCommerceAdapter(payload.platform);
      const normalized = adapter.parseProductWebhook(payload.body);
      if (normalized) {
        await upsertNormalizedProducts(payload.shopId, [normalized]);
      }
      await prisma.deadLetterJob.update({
        where: { id: job.id },
        data: { resolvedAt: new Date() },
      });
      replayed.push({ id: job.id, ok: true });
    } catch (err) {
      logError("dlq_replay_failed", err, { jobId: job.id });
      replayed.push({
        id: job.id,
        ok: false,
        error: err instanceof Error ? err.message : "Replay failed",
      });
    }
  }

  return Response.json({ ok: true, replayed });
};
