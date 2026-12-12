import type { ActionFunctionArgs } from "react-router";
import { runBillingMaintenance } from "../services/billing.server";
import { verifyInternalOrCronAuth } from "../utils/internal-auth.server";

/**
 * Daily billing maintenance cron (POST /cron/billing-maintenance).
 * Resets expired 30-day usage cycles, enforces PAST_DUE grace expiry, and flushes overage reports.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }
  if (!(await verifyInternalOrCronAuth(request))) {
    return new Response("Unauthorized", { status: 401 });
  }

  const summary = await runBillingMaintenance();
  return new Response(JSON.stringify({ ok: true, ...summary }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};
