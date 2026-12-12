import { describe, expect, it, vi } from "vitest";

vi.mock("../../db.server", () => ({ default: {} }));

import { getCommerceAdapter } from "../registry";

describe("CommerceAdapter registry and implementations", () => {
  it("parses Shopify webhook payloads into NormalizedProduct", () => {
    const adapter = getCommerceAdapter("SHOPIFY");
    const product = adapter.parseProductWebhook({
      id: 12345,
      title: "Trail Jacket",
      body_html: "<p>Waterproof <b>shell</b></p>",
      tags: "outerwear, rain",
      variants: [
        {
          id: 987,
          title: "M / Black",
          price: "120.00",
          inventory_quantity: 4,
        },
      ],
    });

    expect(product).toEqual({
      externalProductId: "gid://shopify/Product/12345",
      title: "Trail Jacket",
      descriptionText: "Waterproof shell",
      variants: [
        {
          id: "gid://shopify/ProductVariant/987",
          title: "M / Black",
          price: "120.00",
          availableForSale: true,
        },
      ],
      tags: "outerwear, rain",
      metafieldsSummary: null,
    });
  });

  it("parses WooCommerce webhook payloads and builds add-to-cart links", async () => {
    const adapter = getCommerceAdapter("WOOCOMMERCE");
    const product = adapter.parseProductWebhook({
      id: 42,
      name: "Trekking Boots",
      short_description: "<p>Grip sole</p>",
      price: "4500",
      stock_status: "instock",
      tags: [{ name: "boots" }, { name: "waterproof" }],
    });

    expect(product?.externalProductId).toBe("42");
    expect(product?.tags).toBe("boots, waterproof");

    const cart = await adapter.createCartLink(
      { storeUrl: "https://example.in/", externalStoreId: "42" },
      [{ externalVariantId: "42", quantity: 2 }],
    );
    expect(cart.checkoutUrl).toBe("https://example.in/?add-to-cart=42&quantity=2");
    expect(cart.itemCount).toBe(2);
  });

  it("builds non-destructive Shopify /cart/add URLs and ajaxAdd payload", async () => {
    const adapter = getCommerceAdapter("SHOPIFY");
    const cart = await adapter.createCartLink(
      { storeUrl: "https://demo.myshopify.com", externalStoreId: "demo.myshopify.com" },
      [{ externalVariantId: "gid://shopify/ProductVariant/111", quantity: 2 }],
    );
    expect(cart.checkoutUrl).toBe(
      "https://demo.myshopify.com/cart/add?id=111&quantity=2",
    );
    expect(cart.ajaxAdd).toEqual({
      endpoint: "/cart/add.js",
      items: [{ id: 111, quantity: 2 }],
    });

    const multi = await adapter.createCartLink(
      { storeUrl: "https://demo.myshopify.com", externalStoreId: "demo.myshopify.com" },
      [
        { externalVariantId: "gid://shopify/ProductVariant/111", quantity: 1 },
        { externalVariantId: "gid://shopify/ProductVariant/222", quantity: 3 },
      ],
    );
    expect(multi.checkoutUrl).toBe(
      "https://demo.myshopify.com/cart/add?items[][id]=111&items[][quantity]=1&items[][id]=222&items[][quantity]=3",
    );
  });

  it("parses BigCommerce webhook payloads and builds cart links", async () => {
    const adapter = getCommerceAdapter("BIGCOMMERCE");
    const product = adapter.parseProductWebhook({
      data: {
        id: 77,
        name: "Leather Satchel",
        description: "<p>Full-grain leather</p>",
        price: "199.00",
        availability: "available",
      },
    });

    expect(product?.externalProductId).toBe("77");
    expect(product?.title).toBe("Leather Satchel");

    const cart = await adapter.createCartLink(
      { storeUrl: "https://bc-store.com", externalStoreId: "hash1" },
      [{ externalVariantId: "77", quantity: 1 }],
    );
    expect(cart.checkoutUrl).toBe(
      "https://bc-store.com/cart.php?action=add&product_id=77&qty=1",
    );
  });
});
