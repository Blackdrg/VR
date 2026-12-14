import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  shopFindUnique: vi.fn(),
  tenantFindUnique: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("../../db.server", () => ({
  default: {
    shop: { findUnique: mocks.shopFindUnique },
    tenant: { findUnique: mocks.tenantFindUnique },
  },
}));

vi.mock("../../utils/logger.server", () => ({
  logError: mocks.logError,
}));

import { syncShopLauncherMetafields } from "../sync.server";

describe("syncShopLauncherMetafields", () => {
  const prevAppUrl = process.env.SHOPIFY_APP_URL;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SHOPIFY_APP_URL = "https://gimik.example.com/";
  });

  afterAll(() => {
    process.env.SHOPIFY_APP_URL = prevAppUrl;
  });

  it("writes gimik_faq.publishable_key and gimik_faq.api_base metafields via Admin GraphQL", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      publishableKey: "pk_live_auto_123",
    });

    const graphql = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: { shop: { id: "gid://shopify/Shop/42" } },
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: { metafieldsSet: { userErrors: [] } },
          }),
        ),
      );

    await syncShopLauncherMetafields({ graphql }, "shop_1", "tenant_1");

    expect(graphql).toHaveBeenCalledTimes(2);
    expect(graphql).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining("metafieldsSet"),
      {
        variables: {
          metafields: [
            {
              ownerId: "gid://shopify/Shop/42",
              namespace: "gimik_faq",
              key: "publishable_key",
              type: "single_line_text_field",
              value: "pk_live_auto_123",
            },
            {
              ownerId: "gid://shopify/Shop/42",
              namespace: "gimik_faq",
              key: "api_base",
              type: "single_line_text_field",
              value: "https://gimik.example.com",
            },
          ],
        },
      },
    );
  });

  it("handles GraphQL errors non-fatally and logs cleanly", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      publishableKey: "pk_live_auto_123",
    });
    const graphql = vi.fn().mockRejectedValue(new Error("Shopify 500"));

    await expect(
      syncShopLauncherMetafields({ graphql }, "shop_1", "tenant_1"),
    ).resolves.toBeUndefined();
    expect(mocks.logError).toHaveBeenCalledWith(
      "sync_launcher_metafields_failed",
      expect.any(Error),
      { shopId: "shop_1" },
    );
  });
});
