import type { ActionFunctionArgs } from "react-router";
import { getCommerceAdapter } from "../adapters/registry";
import prisma from "../db.server";
import { invalidateProductCache } from "../services/cache.server";
import { recordDeadLetterJob } from "../services/tasks.server";
import { verifyInternalOrCronAuth } from "../utils/internal-auth.server";
import { getRequestId, logError } from "../utils/logger.server";

const MAX_ATTEMPTS = 8;

export class PermanentTaskError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentTaskError";
  }
}

async function notifySlackDlq(params: {
  queueName: string;
  taskName: string;
  tenantId?: string | null;
  errorMessage: string;
}) {
  const slackUrl = process.env.SLACK_DLQ_WEBHOOK_URL;
  if (!slackUrl) return;
  await fetch(slackUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text: `*[Gimik DLQ]* Queue \`${params.queueName}\` task \`${params.taskName}\` (tenant: \`${params.tenantId || "unknown"}\`) failed: ${params.errorMessage}`,
    }),
  }).catch(() => {});
}

/**
 * Internal Cloud Tasks worker endpoint (`POST /internal/tasks/process-webhook`)
 * with permanent-vs-transient error classification and DeadLetterJob capture.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  if (!(await verifyInternalOrCronAuth(request))) {
    return new Response("Unauthorized", { status: 401 });
  }

  const requestId = getRequestId(request);
  const retryCount = Number(
    request.headers.get("x-cloudtasks-taskretrycount") || "0",
  );
  const taskName =
    request.headers.get("x-cloudtasks-taskname") ||
    `inline_${crypto.randomUUID()}`;
  const queueName =
    request.headers.get("x-cloudtasks-queuename") || "webhooks-realtime";

  let payload: {
    platform?: "WOOCOMMERCE" | "BIGCOMMERCE" | "CUSTOM_API";
    tenantId?: string;
    shopId?: string;
    body?: Record<string, unknown>;
  };
  try {
    payload = (await request.json()) as typeof payload;
  } catch {
    await recordDeadLetterJob({
      queueName,
      taskName,
      payload: {},
      error: "400 Malformed JSON payload",
      attempts: retryCount + 1,
      requestId,
    });
    return new Response(JSON.stringify({ ok: false, dlq: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    if (!payload.shopId || !payload.platform || !payload.body) {
      await recordDeadLetterJob({
        queueName,
        taskName,
        tenantId: payload.tenantId ?? null,
        payload: payload as Record<string, unknown>,
        error: "400 Missing shopId, platform, or body",
        attempts: retryCount + 1,
        requestId,
      });
      return new Response(JSON.stringify({ ok: false, dlq: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    const adapter = getCommerceAdapter(payload.platform);
    const normalized = adapter.parseProductWebhook(payload.body);
    if (normalized) {
      const variantsSummary = normalized.variants
        .map(
          (v) =>
            `${v.title}: ${v.price} (${v.availableForSale ? "In stock" : "Out of stock"})`,
        )
        .join(" | ");

      await prisma.productContext.upsert({
        where: {
          shopId_shopifyProductId: {
            shopId: payload.shopId,
            shopifyProductId: normalized.externalProductId,
          },
        },
        update: {
          title: normalized.title,
          descriptionText: normalized.descriptionText,
          variantsSummary,
          variantsJson: JSON.stringify(normalized.variants),
          tags: normalized.tags,
        },
        create: {
          shopId: payload.shopId,
          shopifyProductId: normalized.externalProductId,
          title: normalized.title,
          descriptionText: normalized.descriptionText,
          variantsSummary,
          variantsJson: JSON.stringify(normalized.variants),
          tags: normalized.tags,
        },
      });
      await invalidateProductCache(payload.shopId, normalized.externalProductId);
    }

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logError("worker_process_webhook_failed", err, {
      taskName,
      retryCount,
      tenantId: payload.tenantId,
    });

    // Final retry exhausted or permanent error -> capture in DeadLetterJob and ACK 200
    if (err instanceof PermanentTaskError || retryCount >= MAX_ATTEMPTS - 1) {
      await recordDeadLetterJob({
        queueName,
        taskName,
        tenantId: payload.tenantId ?? null,
        payload: payload as Record<string, unknown>,
        error: message,
        attempts: retryCount + 1,
      });
      void notifySlackDlq({
        queueName,
        taskName,
        tenantId: payload.tenantId,
        errorMessage: message,
      });
      return new Response(JSON.stringify({ ok: false, dlq: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Transient failure -> 503 triggers Cloud Tasks exponential backoff
    return new Response(JSON.stringify({ ok: false, retry: true }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  }
};
