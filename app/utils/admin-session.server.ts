import { redirect } from "react-router";
import prisma from "../db.server";
import { requireDashboardAuth } from "../services/auth.server";
import { ensureShopRecord } from "../services/billing.server";
import { authenticate } from "../shopify.server";
import { SESSION_COOKIE_NAME } from "./auth-context.server";

export interface AdminRouteContext {
  platform: "SHOPIFY" | "STANDALONE";
  role: "OWNER" | "ADMIN" | "VIEWER";
  userId: string | null;
  tenantId: string;
  shop: Awaited<ReturnType<typeof ensureShopRecord>>;
  admin: Awaited<ReturnType<typeof authenticate.admin>>["admin"] | null;
  shopDomain: string;
}

export function assertRole(
  ctx: Pick<AdminRouteContext, "role">,
  allowedRoles: ReadonlyArray<AdminRouteContext["role"]>,
): void {
  if (!allowedRoles.includes(ctx.role)) {
    throw new Response(
      JSON.stringify({ error: "Forbidden: insufficient role permissions." }),
      {
        status: 403,
        headers: { "Content-Type": "application/json" },
      },
    );
  }
}

/**
 * Resolves either a Shopify embedded admin session or a Standalone cookie session
 * into a unified context with tenantId, shop, and optional Shopify admin client.
 */
export async function resolveAdminContext(
  request: Request,
): Promise<AdminRouteContext> {
  const url = new URL(request.url);
  const cookie = request.headers.get("Cookie") || "";
  const hasStandaloneCookie = cookie.includes(`${SESSION_COOKIE_NAME}=`);
  const hasShopifyHint =
    url.searchParams.has("shop") ||
    url.searchParams.has("id_token") ||
    url.searchParams.has("embedded") ||
    url.searchParams.has("host") ||
    request.headers.get("Sec-Fetch-Dest") === "iframe" ||
    Boolean(request.headers.get("Authorization")?.startsWith("Bearer "));

  if (hasStandaloneCookie && !hasShopifyHint) {
    const auth = await requireDashboardAuth(request);
    const tenant = await prisma.tenant.findUnique({
      where: { id: auth.tenantId },
      include: { shop: { include: { widgetConfig: true, policyContext: true } } },
    });
    const shop =
      tenant?.shop ??
      (await ensureShopRecord(`standalone-${auth.tenantId}.local`));
    return {
      platform: "STANDALONE",
      role: auth.role,
      userId: auth.userId,
      tenantId: auth.tenantId,
      shop,
      admin: null,
      shopDomain: shop.shopDomain,
    };
  }

  if (!hasShopifyHint) {
    throw redirect("/login");
  }

  const { admin, session } = await authenticate.admin(request);
  const shop = await ensureShopRecord(session.shop);
  let tenantId = shop.tenantId;
  if (!tenantId) {
    const tenant = await prisma.tenant.findFirst({
      where: { shop: { id: shop.id } },
      select: { id: true },
    });
    if (!tenant?.id) {
      throw new Error(`No Tenant linked for Shopify shop ${session.shop}`);
    }
    tenantId = tenant.id;
  }

  return {
    platform: "SHOPIFY",
    role: "OWNER",
    userId: null,
    tenantId,
    shop,
    admin,
    shopDomain: session.shop,
  };
}
