import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { recordAuditLog } from "../utils/audit.server";
import {
  authenticateSdkTenant,
  buildSdkCorsHeaders,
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

export const action = async ({ request }: ActionFunctionArgs) => {
  const origin = request.headers.get("origin");
  const corsHeaders = buildSdkCorsHeaders(origin);

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const auth = await authenticateSdkTenant(request, { skipWidgetTokenCheck: true });
  if (!auth.ok) {
    return new Response(JSON.stringify({ error: auth.error }), {
      status: auth.status,
      headers: corsHeaders,
    });
  }

  let count = 1;
  let productId: string | undefined;
  try {
    const raw = (await request.text()).trim();
    if (raw) {
      const body = JSON.parse(raw) as { count?: number; productId?: string };
      if (typeof body.count === "number" && body.count > 0 && body.count <= 100) {
        count = Math.floor(body.count);
      }
      if (typeof body.productId === "string") {
        productId = body.productId;
      }
    }
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
      status: 400,
      headers: corsHeaders,
    });
  }

  await recordAuditLog({
    tenantId: auth.tenant.id,
    actor: "widget_sdk",
    action: "WIDGET_IMPRESSION_BATCH",
    resource: productId ?? "storewide",
    metadata: { count },
  });

  return new Response(JSON.stringify({ ok: true, count }), {
    status: 200,
    headers: corsHeaders,
  });
};
