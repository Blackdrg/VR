export function getRequestId(request?: Request | null): string {
  const headerId =
    request?.headers.get("x-request-id")?.trim() ||
    request?.headers.get("x-cloud-trace-context")?.split("/")[0]?.trim();
  return headerId || (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `req_${Date.now()}`);
}

function reportToSentry(
  event: string,
  errObj: { name?: string; message: string; stack?: string },
  context: Record<string, unknown>,
): void {
  const dsn = process.env.SENTRY_DSN?.trim();
  if (!dsn) return;
  try {
    const parsed = new URL(dsn);
    const publicKey = parsed.username;
    const projectId = parsed.pathname.replace(/^\/+/, "");
    if (!publicKey || !projectId) return;
    const storeUrl = `${parsed.protocol}//${parsed.host}/api/${projectId}/store/`;
    fetch(storeUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${publicKey}, sentry_client=gimik-logger/1.0`,
      },
      body: JSON.stringify({
        event_id: crypto.randomUUID?.().replace(/-/g, ""),
        timestamp: Math.floor(Date.now() / 1000),
        platform: "node",
        level: "error",
        logger: event,
        message: `${event}: ${errObj.message}`,
        tags: context.requestId ? { requestId: String(context.requestId) } : undefined,
        extra: { ...context, stack: errObj.stack },
      }),
      signal: AbortSignal.timeout(2000),
    }).catch(() => {});
  } catch {
    // Ignore invalid SENTRY_DSN
  }
}

/**
 * Structured JSON error logger for production log drains (Fly.io, Render,
 * Cloud Run) with optional webhook alerting via ERROR_WEBHOOK_URL and Sentry via SENTRY_DSN.
 */
export function logError(
  event: string,
  error: unknown,
  context: Record<string, unknown> = {},
): void {
  const errObj =
    error instanceof Error
      ? { name: error.name, message: error.message, stack: error.stack }
      : { message: String(error) };

  const payload = {
    level: "error",
    timestamp: new Date().toISOString(),
    event,
    error: errObj,
    ...context,
  };

  console.error(JSON.stringify(payload));
  reportToSentry(event, errObj, context);

  const webhookUrl = process.env.ERROR_WEBHOOK_URL;
  if (webhookUrl) {
    fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => {
      // Never throw from error alerting
    });
  }
}

export function logWarn(
  event: string,
  context: Record<string, unknown> = {},
): void {
  const payload = {
    level: "warn",
    timestamp: new Date().toISOString(),
    event,
    ...context,
  };
  console.warn(JSON.stringify(payload));
}
