import { describe, expect, it } from "vitest";
import { generateProductQuickChips } from "../quick-chips.server";

describe("quick-chips.server", () => {
  it("generates apparel quick chips", () => {
    expect(
      generateProductQuickChips({
        title: "Organic Cotton Hoodie",
        tags: "apparel, winter",
      }),
    ).toEqual(["Wash & care?", "Size & fit?", "Return policy?"]);
  });

  it("generates electronics quick chips", () => {
    expect(
      generateProductQuickChips({
        title: "Wireless Bluetooth Headphones",
        descriptionText: "30h battery life and USB-C charging.",
      }),
    ).toEqual(["Battery life?", "Compatibility?", "Warranty?"]);
  });

  it("generates skincare quick chips", () => {
    expect(
      generateProductQuickChips({
        title: "Daily SPF50 Sunscreen Serum",
      }),
    ).toEqual(["Key ingredients?", "Skin type?", "Shipping time?"]);
  });

  it("generates furniture quick chips", () => {
    expect(
      generateProductQuickChips({
        title: "Solid Oak Dining Table",
      }),
    ).toEqual(["Dimensions?", "Assembly needed?", "Shipping time?"]);
  });

  it("falls back to storewide default chips for generic products", () => {
    expect(
      generateProductQuickChips({
        title: "Gift Card",
      }),
    ).toEqual(["Shipping time?", "Return policy?", "Size & fit?"]);
  });
});
