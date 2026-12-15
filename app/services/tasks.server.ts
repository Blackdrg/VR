import prisma from "../db.server";
import { logError } from "../utils/logger.server";
import { isStressMockExternal } from "../utils/stress-mock.server";

export type CloudTaskQueueName =
  | "webhooks-realtime"
  | "catalog-sync"
  | "digests-and-crons";

export interface EnqueueTaskInput {
  queue: CloudTaskQueueName;
  path: string;
  payload: Record<string, unknown>;
  taskName?: string;
  requestId?: string;
}

async function getCloudTasksAccessToken(): Promise<string | null> {
  if (process.env.CLOUD_TASKS_ACCESS_TOKEN) {
    return process.env.CLOUD_TASKS_ACCESS_TOKEN;
  }
  if (process.env.CLOUD_TASKS_ENABLED === "true" && process.env.K_SERVICE) {
    try {
      const res = await fetch(
        "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
        {
          headers: { "Metadata-Flavor": "Google" },
          signal: AbortSignal.timeout(2000),
        },
      );
      if (res.ok) {
        const json = (await res.json()) as { access_token?: string };
        return json.access_token ?? null;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function isCloudTasksConfigured(): boolean {
  if (isStressMockExternal()) return false;
  const project = process.env.CLOUD_TASKS_PROJECT;
  const baseUrl = (
    process.env.CLOUD_TASKS_SERVICE_URL ||
    process.env.SHOPIFY_APP_URL ||
    ""
  ).replace(/\/$/, "");
  const hasTokenOrCloudRun = Boolean(
    process.env.CLOUD_TASKS_ACCESS_TOKEN ||
      (process.env.CLOUD_TASKS_ENABLED === "true" && process.env.K_SERVICE),
  );
  return Boolean(project && baseUrl && hasTokenOrCloudRun);
}

/**
 * Enqueues an async job onto Google Cloud Tasks when CLOUD_TASKS_PROJECT +
 * CLOUD_TASKS_LOCATION + CLOUD_TASKS_SERVICE_URL are configured, with OIDC
 * service account auth. In local/non-GCP environments, resolves cleanly as a no-op
 * or executes an inline handler when provided.
 */
export async function enqueueCloudTask(
  input: EnqueueTaskInput,
  inlineFallback?: () => Promise<void>,
): Promise<{ queued: boolean; mode: "cloud_tasks" | "inline" }> {
  if (isStressMockExternal()) {
    return { queued: true, mode: "inline" };
  }

  const project = process.env.CLOUD_TASKS_PROJECT;
  const location = process.env.CLOUD_TASKS_LOCATION || "us-central1";
  const baseUrl = (
    process.env.CLOUD_TASKS_SERVICE_URL ||
    process.env.SHOPIFY_APP_URL ||
    ""
  ).replace(/\/$/, "");
  const accessToken = await getCloudTasksAccessToken();

  if (!project || !baseUrl || !accessToken) {
    if (inlineFallback) {
      inlineFallback().catch((err) => {
        logError("inline_task_failed", err, { path: input.path });
      });
    }
    return { queued: Boolean(inlineFallback), mode: "inline" };
  }

  const parent = `projects/${project}/locations/${location}/queues/${input.queue}`;
  const url = `${baseUrl}${input.path}`;
  const body = {
    task: {
      ...(input.taskName ? { name: `${parent}/tasks/${input.taskName}` } : {}),
      httpRequest: {
        httpMethod: "POST",
        url,
        headers: {
          "Content-Type": "application/json",
          ...(input.requestId ? { "X-Request-Id": input.requestId } : {}),
          ...(process.env.INTERNAL_TASK_SECRET
            ? { "X-Internal-Task-Secret": process.env.INTERNAL_TASK_SECRET }
            : {}),
        },
        body: Buffer.from(JSON.stringify(input.payload), "utf8").toString(
          "base64",
        ),
        ...(process.env.CLOUD_TASKS_INVOKER_SA
          ? {
              oidcToken: {
                serviceAccountEmail: process.env.CLOUD_TASKS_INVOKER_SA,
              },
            }
          : {}),
      },
    },
  };

  const res = await fetch(
    `https://cloudtasks.googleapis.com/v2/${parent}/tasks`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Cloud Tasks enqueue failed (${res.status}): ${errText}`);
  }

  return { queued: true, mode: "cloud_tasks" };
}

/**
 * Persists a permanently failed or retry-exhausted job into DeadLetterJob.
 */
export async function recordDeadLetterJob(params: {
  queueName: string;
  taskName: string;
  tenantId?: string | null;
  payload: Record<string, unknown>;
  error: string;
  attempts: number;
  requestId?: string;
}) {
  const storedPayload = params.requestId
    ? { ...params.payload, _requestId: params.requestId }
    : params.payload;
  return prisma.deadLetterJob.upsert({
    where: { taskName: params.taskName },
    update: {
      error: params.error.slice(0, 2000),
      attempts: params.attempts,
      resolvedAt: null,
    },
    create: {
      queueName: params.queueName,
      taskName: params.taskName,
      tenantId: params.tenantId ?? null,
      payload: storedPayload as never,
      error: params.error.slice(0, 2000),
      attempts: params.attempts,
    },
  });
}
