import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { getCommerceAdapter } from "../adapters/registry";
import prisma from "../db.server";
import { isGrowthOrAbove } from "../services/billing.server";
import { searchCatalogProducts } from "../services/catalog-search.server";
import { checkRateLimitAsync } from "../services/ratelimit.server";
import { getClientIp } from "../utils/proxy-hmac.server";
import { normalizeProductGid } from "../utils/sanitize.server";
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

function rpcResult(id: unknown, result: unknown, headers: HeadersInit) {
  return new Response(
    JSON.stringify({ jsonrpc: "2.0", id: id ?? null, result }),
    { status: 200, headers },
  );
}

function rpcError(
  id: unknown,
  code: number,
  message: string,
  headers: HeadersInit,
  status = 200,
) {
  return new Response(
    JSON.stringify({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }),
    { status, headers },
  );
}

/**
 * Agent-Ready Product Truth MCP endpoint (POST /api/ucp/mcp).
 * Exposes verified product specs, merchant-pinned FaqCache overrides,
 * store policies, and cart links to external shopping agents.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const origin = request.headers.get("origin");
  const corsHeaders = buildSdkCorsHeaders(origin);

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const auth = await authenticateSdkTenant(request, { skipWidgetTokenCheck: true });
  if (!auth.ok) {
    return rpcError(null, -32001, auth.error, corsHeaders, auth.status);
  }
  if (!isGrowthOrAbove(auth.tenant.planTier)) {
    return rpcError(
      null,
      -32003,
      "MCP endpoint requires a Growth or Enterprise plan.",
      corsHeaders,
      403,
    );
  }

  const ipRate = await checkRateLimitAsync(`mcp:${getClientIp(request)}`, 30, 60_000);
  const tenantRate = await checkRateLimitAsync(`mcp-tenant:${auth.tenant.id}`, 120, 60_000);
  if (!ipRate.allowed || !tenantRate.allowed) {
    return rpcError(null, -32005, "Rate limit exceeded", corsHeaders, 429);
  }

  let body: {
    id?: unknown;
    method?: string;
    params?: { name?: string; arguments?: Record<string, unknown> };
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return rpcError(null, -32700, "Parse error", corsHeaders, 400);
  }

  const { id, method, params } = body;
  const shop = auth.tenant.shop;

  if (method === "initialize") {
    return rpcResult(
      id,
      {
        protocolVersion: "2025-03-26",
        serverInfo: { name: "gimik-ucp-mcp", version: "1.0.0" },
        capabilities: { tools: {} },
      },
      corsHeaders,
    );
  }

  if (method === "tools/list") {
    return rpcResult(
      id,
      {
        tools: [
          {
            name: "get_product_truth",
            description:
              "Returns verified product specs, variants, store policies, and merchant-pinned FAQs.",
            inputSchema: {
              type: "object",
              properties: { productId: { type: "string" } },
              required: ["productId"],
            },
          },
          {
            name: "search_catalog_truth",
            description:
              "Searches the store catalog with optional maxPrice and inStockOnly filters.",
            inputSchema: {
              type: "object",
              properties: {
                query: { type: "string" },
                maxPrice: { type: "number" },
                inStockOnly: { type: "boolean" },
              },
              required: ["query"],
            },
          },
          {
            name: "create_cart_link",
            description: "Generates a direct checkout URL for variant items.",
            inputSchema: {
              type: "object",
              properties: {
                items: { type: "array" },
              },
              required: ["items"],
            },
          },
        ],
      },
      corsHeaders,
    );
  }

  if (method === "tools/call") {
    if (!shop) {
      return rpcError(id, -32002, "Store not connected", corsHeaders);
    }
    const toolName = params?.name;
    const args = params?.arguments ?? {};

    if (toolName === "get_product_truth") {
      const productId = normalizeProductGid(String(args.productId || ""));
      const [product, pinnedFaqs] = await Promise.all([
        prisma.productContext.findUnique({
          where: {
            shopId_shopifyProductId: {
              shopId: shop.id,
              shopifyProductId: productId,
            },
          },
        }),
        prisma.faqCache.findMany({
          where: {
            shopId: shop.id,
            shopifyProductId: productId,
            isMerchantEdited: true,
          },
          select: { originalQuestion: true, answerText: true },
        }),
      ]);

      return rpcResult(
        id,
        {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                product,
                pinnedFaqs,
                policies: {
                  shippingPolicy: shop.policyContext?.shippingPolicy ?? null,
                  refundPolicy: shop.policyContext?.refundPolicy ?? null,
                },
              }),
            },
          ],
        },
        corsHeaders,
      );
    }

    if (toolName === "search_catalog_truth") {
      const items = await searchCatalogProducts({
        shopId: shop.id,
        query: String(args.query || ""),
        maxPrice: typeof args.maxPrice === "number" ? args.maxPrice : undefined,
        inStockOnly: Boolean(args.inStockOnly),
      });
      return rpcResult(
        id,
        { content: [{ type: "text", text: JSON.stringify({ items }) }] },
        corsHeaders,
      );
    }

    if (toolName === "create_cart_link") {
      const adapter = getCommerceAdapter("SHOPIFY");
      const rawItems = Array.isArray(args.items)
        ? (args.items as Array<{ variantId?: string; quantity?: number }>)
        : [];
      const cart = await adapter.createCartLink(
        {
          storeUrl: `https://${shop.shopDomain}`,
          externalStoreId: shop.shopDomain,
        },
        rawItems
          .filter((i) => i.variantId)
          .map((i) => ({
            externalVariantId: String(i.variantId),
            quantity: typeof i.quantity === "number" ? i.quantity : 1,
          })),
      );
      return rpcResult(
        id,
        { content: [{ type: "text", text: JSON.stringify(cart) }] },
        corsHeaders,
      );
    }

    return rpcError(id, -32601, `Unknown tool: ${toolName}`, corsHeaders);
  }

  return rpcError(id, -32601, `Method not found: ${method}`, corsHeaders);
};
