/**
 * Structured JSON error logger for production log drains (Fly.io, Render,
 * Cloud Run) with optional webhook alerting via ERROR_WEBHOOK_URL.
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
