import type { ActionFunctionArgs } from "react-router";
import { purgeExpiredCache } from "../services/cache.server";
import { buildObjectionReport } from "../services/objection-intelligence.server";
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
