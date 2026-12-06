import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
}));

vi.mock("../../db.server", () => ({
  default: {
    productContext: { findMany: mocks.findMany },
  },
}));

import { searchCatalogProducts } from "../catalog-search.server";

describe("searchCatalogProducts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("filters products by maxPrice and inStockOnly", async () => {
    mocks.findMany.mockResolvedValue([
      {
        shopifyProductId: "gid://shopify/Product/1",
        title: "Waterproof Trekking Boots",
        descriptionText: "All-weather mountain boots",
        tags: "boots, waterproof",
        variantsJson: JSON.stringify([
          { id: "v1", title: "Size 9", price: "4500", availableForSale: true },
          { id: "v2", title: "Size 10", price: "6000", availableForSale: true },
          { id: "v3", title: "Size 8", price: "4000", availableForSale: false },
        ]),
      },
      {
        shopifyProductId: "gid://shopify/Product/2",
        title: "Luxury Alpine Boots",
        descriptionText: "Pro expedition boots",
        tags: "boots",
        variantsJson: JSON.stringify([
          { id: "v4", title: "Size 9", price: "9500", availableForSale: true },
        ]),
      },
    ]);

    const res = await searchCatalogProducts({
      shopId: "shop1",
      query: "waterproof boots",
      maxPrice: 5000,
      inStockOnly: true,
    });

    expect(res).toHaveLength(1);
    expect(res[0].title).toBe("Waterproof Trekking Boots");
    expect(res[0].matchingVariants).toHaveLength(1);
    expect(res[0].matchingVariants[0].id).toBe("v1");
  });
});
