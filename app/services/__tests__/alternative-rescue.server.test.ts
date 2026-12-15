import { describe, expect, it, vi } from "vitest";

vi.mock("../catalog-search.server", () => ({
  searchCatalogProducts: vi.fn(async () => [
    {
      shopifyProductId: "gid://shopify/Product/111",
      title: "14-inch Compact Sleeve",
      descriptionSnippet: "Fits 14-inch laptops",
      tags: "laptop",
      matchingVariants: [
        {
          id: "gid://shopify/ProductVariant/9001",
          title: "Black",
          price: "39.00",
          availableForSale: true,
        },
      ],
    },
    {
      shopifyProductId: "gid://shopify/Product/222",
      title: "16-inch Pro Laptop Sleeve",
      descriptionSnippet: "Fits 16-inch MacBook Pro",
      tags: "laptop,16-inch",
      matchingVariants: [
        {
          id: "gid://shopify/ProductVariant/9002",
          title: "Charcoal / 16-inch",
          price: "49.00",
          availableForSale: true,
        },
      ],
    },
  ]),
}));

import {
  findAlternativeRescueProducts,
  isDisqualifyingQuestionOrAnswer,
} from "../alternative-rescue.server";

describe("alternative-rescue.server", () => {
  it("detects disqualifying answers and alternative intent", () => {
    expect(
      isDisqualifyingQuestionOrAnswer(
        "Will this fit a 16-inch laptop?",
        "No, it only fits up to 14-inch laptops.",
      ),
    ).toBe(true);

    expect(
      isDisqualifyingQuestionOrAnswer(
        "Is this available in cotton?",
        "Unfortunately, this style is not available in cotton.",
      ),
    ).toBe(true);

    expect(
      isDisqualifyingQuestionOrAnswer(
        "Do you have a bigger alternative?",
        "Here are our sizes.",
      ),
    ).toBe(true);

    expect(
      isDisqualifyingQuestionOrAnswer(
        "How fast does this ship?",
        "Orders ship within 24 hours with free tracking.",
      ),
    ).toBe(false);
  });

  it("excludes current product and returns 1-click alternative rescue cards", async () => {
    const cards = await findAlternativeRescueProducts({
      shopId: "shop_1",
      currentProductId: "gid://shopify/Product/111",
      question: "Will this fit a 16-inch laptop?",
      answer: "No, it only fits 14-inch laptops.",
    });

    expect(cards).toHaveLength(1);
    expect(cards[0].shopifyProductId).toBe("gid://shopify/Product/222");
    expect(cards[0].title).toBe("16-inch Pro Laptop Sleeve");
    expect(cards[0].variantId).toBe("9002");
    expect(cards[0].price).toBe("49.00");
    expect(cards[0].url).toContain("/search?q=");
  });
});
