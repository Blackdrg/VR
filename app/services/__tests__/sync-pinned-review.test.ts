import { beforeEach, describe, expect, it, vi } from "vitest";

const { invalidateProductCacheMock, invalidateShopCacheMock, prismaMock } =
  vi.hoisted(() => ({
    invalidateProductCacheMock: vi.fn().mockResolvedValue({ count: 0 }),
    invalidateShopCacheMock: vi.fn().mockResolvedValue({ count: 0 }),
    prismaMock: {
      shop: {
        findUnique: vi.fn(),
        update: vi.fn(),
      },
      productContext: {
        findUnique: vi.fn(),
        upsert: vi.fn(),
      },
      policyContext: {
        findUnique: vi.fn(),
        upsert: vi.fn(),
      },
    },
  }));

vi.mock("../cache.server", () => ({
  invalidateProductCache: invalidateProductCacheMock,
  invalidateShopCache: invalidateShopCacheMock,
}));

vi.mock("../../db.server", () => ({
  default: prismaMock,
}));

import { upsertNormalizedProducts } from "../../adapters/catalog-store.server";
import { syncPoliciesAndPages, syncProductFromWebhook } from "../sync.server";

describe("Blocker 1: Store sync only flags pinned answers when content actually changes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("persistCatalogProducts does not invalidate cache when product content is unchanged", async () => {
    prismaMock.shop.findUnique.mockResolvedValue({ id: "shop-1" });
    const variants = [
      {
        id: "v1",
        title: "Small",
        price: "10.00",
        availableForSale: true,
      },
    ];
    prismaMock.productContext.findUnique.mockResolvedValue({
      title: "Shirt",
      descriptionText: "Cotton shirt",
      variantsSummary: "Small: 10.00 (In stock)",
      variantsJson: JSON.stringify(variants),
      tags: "apparel",
      metafieldsSummary: null,
    });
    prismaMock.productContext.upsert.mockResolvedValue({});
    prismaMock.shop.update.mockResolvedValue({});

    await upsertNormalizedProducts("woo-store.com", [
      {
        externalProductId: "p1",
        title: "Shirt",
        descriptionText: "Cotton shirt",
        variants,
        tags: "apparel",
        metafieldsSummary: null,
      },
    ]);

    expect(invalidateProductCacheMock).not.toHaveBeenCalled();
  });

  it("syncShopPolicies does not invalidate shop cache when policies are unchanged", async () => {
    prismaMock.policyContext.findUnique.mockResolvedValue({
      shippingPolicy: "Free shipping over $50",
      refundPolicy: "30-day returns",
      privacyPolicy: "We respect privacy",
      storePagesContext: null,
    });
    prismaMock.policyContext.upsert.mockResolvedValue({});

    const admin = {
      graphql: vi.fn().mockResolvedValue({
        json: async () => ({
          data: {
            shop: {
              email: "help@store.com",
              currencyCode: "USD",
              shippingPolicy: { body: "<p>Free shipping over $50</p>" },
              refundPolicy: { body: "<p>30-day returns</p>" },
              privacyPolicy: { body: "<p>We respect privacy</p>" },
            },
          },
        }),
      }),
    };

    await syncPoliciesAndPages(admin as any, "shop-1", "test.myshopify.com");

    expect(invalidateShopCacheMock).not.toHaveBeenCalled();
  });

  it("upsertProductFromWebhook does not invalidate cache when product is unchanged", async () => {
    prismaMock.shop.findUnique.mockResolvedValue({ id: "shop-1" });
    const variants = [
      {
        id: "gid://shopify/ProductVariant/1",
        title: "Default",
        price: "25.00",
        availableForSale: true,
      },
    ];
    prismaMock.productContext.findUnique.mockResolvedValueOnce(null);
    prismaMock.productContext.upsert.mockResolvedValue({});

    const payload = {
      id: 123,
      title: "Hat",
      body_html: "<p>Wool hat</p>",
      tags: "hats",
      variants: [
        {
          id: 1,
          title: "Default",
          price: "25.00",
          inventory_management: null,
        },
      ],
    };

    await syncProductFromWebhook("test.myshopify.com", payload);
    expect(invalidateProductCacheMock).toHaveBeenCalledTimes(1);

    const created = prismaMock.productContext.upsert.mock.calls[0][0].create;
    prismaMock.productContext.findUnique.mockResolvedValueOnce(created);
    invalidateProductCacheMock.mockClear();

    await syncProductFromWebhook("test.myshopify.com", payload);
    expect(invalidateProductCacheMock).not.toHaveBeenCalled();
  });
});
