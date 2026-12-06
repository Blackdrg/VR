import { logError } from "../utils/logger.server";

export type ObservableOp =
  | "gemini.ask"
  | "gemini.agent"
  | "pgvector.l2"
  | "shopify.sync";

/**
 * Measures operation latency and emits structured Cloud Logging JSON on stdout
 * so Cloud Monitoring can build p50/p95/p99 log-based metrics without heavy APM overhead.
 */
export async function traceAndLogLatency<T>(
  op: ObservableOp,
  tenantId: string,
  fn: () => Promise<T>,
): Promise<T> {
  const start = performance.now();
  let status: "ok" | "error" = "ok";

  try {
    return await fn();
  } catch (err) {
    status = "error";
    logError(`op_failed_${op}`, err, { op, tenantId });
    throw err;
  } finally {
    const latencyMs = Math.round(performance.now() - start);
    console.log(
      JSON.stringify({
        severity: latencyMs > 3000 ? "WARNING" : "INFO",
        metricType: "gimik_op_latency",
        op,
        tenantId,
        status,
        latencyMs,
      }),
    );
  }
}
