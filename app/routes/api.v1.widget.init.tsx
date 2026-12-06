import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { checkRateLimitAsync } from "../services/ratelimit.server";
import { getClientIp } from "../utils/proxy-hmac.server";
import {
  authenticateSdkTenant,
  buildSdkCorsHeaders,
  hashIpForToken,
  signWidgetToken,
} from "../utils/sdk-auth.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const corsHeaders = buildSdkCorsHeaders(request.headers.get("origin"));
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  return new Response(JSON.stringify({ error: "Method not allowed" }), {
    status: 405,
    headers: corsHeaders,
  });
};

/**
 * Mints a short-lived (30m) HMAC-signed widget session token scoped to
 * { tenantId, origin, ipHash } to stop non-browser curl/script spoofing.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const origin = request.headers.get("origin");
  const corsHeaders = buildSdkCorsHeaders(origin);

  const auth = await authenticateSdkTenant(request, { skipWidgetTokenCheck: true });
  if (!auth.ok) {
    return new Response(JSON.stringify({ error: auth.error }), {
      status: auth.status,
      headers: corsHeaders,
    });
  }

  const rate = await checkRateLimitAsync(`init:${getClientIp(request)}`, 30);
  if (!rate.allowed) {
    return new Response(JSON.stringify({ error: "Too many init requests" }), {
      status: 429,
      headers: corsHeaders,
    });
  }

  const ipHash = hashIpForToken(getClientIp(request));
  const normalizedOrigin = (origin || new URL(request.url).origin)
    .trim()
    .toLowerCase()
    .replace(/\/$/, "");
  const token = signWidgetToken({
    tenantId: auth.tenant.id,
    origin: normalizedOrigin,
    ipHash,
  });

  return new Response(
    JSON.stringify({ token, expiresIn: 1800 }),
    { status: 200, headers: corsHeaders },
  );
};
