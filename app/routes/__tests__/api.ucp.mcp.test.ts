import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authenticateSdkTenant: vi.fn(),
  productFindUnique: vi.fn(),
  faqFindMany: vi.fn(),
}));

vi.mock("../../utils/sdk-auth.server", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../utils/sdk-auth.server")>();
  return {
    ...actual,
    authenticateSdkTenant: mocks.authenticateSdkTenant,
  };
});

vi.mock("../../db.server", () => ({
  default: {
    productContext: { findUnique: mocks.productFindUnique },
    faqCache: { findMany: mocks.faqFindMany },
  },
}));

import { action } from "../api.ucp.mcp";

function callMcp(body: unknown) {
  const request = new Request("https://example.com/api/ucp/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-gimik-key": "pk_live_test",
    },
    body: JSON.stringify(body),
  });
  return action({
    request,
    params: {},
    context: {},
    url: new URL(request.url),
    pattern: "/api/ucp/mcp",
  });
}

describe("api.ucp.mcp", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticateSdkTenant.mockResolvedValue({
      ok: true,
      origin: null,
      tenant: {
        id: "t1",
        planTier: "GROWTH",
        shop: {
          id: "s1",
          shopDomain: "demo.myshopify.com",
          policyContext: { shippingPolicy: "Ships in 2 days", refundPolicy: null },
        },
      },
    });
  });

  it("lists MCP tools", async () => {
    const res = await callMcp({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const json = (await res.json()) as { result: { tools: Array<{ name: string }> } };
    expect(res.status).toBe(200);
    expect(json.result.tools.map((t) => t.name)).toContain("get_product_truth");
  });

  it("returns product truth with merchant-pinned FAQs", async () => {
    mocks.productFindUnique.mockResolvedValue({
      shopifyProductId: "gid://shopify/Product/123",
      title: "Canvas Pack",
    });
    mocks.faqFindMany.mockResolvedValue([
      { originalQuestion: "Waterproof?", answerText: "Yes, IPX4 rated." },
    ]);

    const res = await callMcp({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "get_product_truth", arguments: { productId: "123" } },
    });
    const json = (await res.json()) as {
      result: { content: Array<{ text: string }> };
    };
    const parsed = JSON.parse(json.result.content[0].text) as {
      pinnedFaqs: Array<{ answerText: string }>;
    };
    expect(parsed.pinnedFaqs[0].answerText).toBe("Yes, IPX4 rated.");
  });
});
