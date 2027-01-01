import { describe, expect, it } from "vitest";
import {
  isDynamicAnswer,
  isDynamicQuery,
  saveCachedAnswer,
} from "../cache.server";

describe("H5 & H7: Dynamic price/stock detection and merchant-approved caching", () => {
  it("H7: detects price and stock in DE, FR, ES, HI, Hinglish, Rs., rupees, sold out", () => {
    expect(isDynamicQuery("Wie viel kostet das?")).toBe(true);
    expect(isDynamicQuery("Ist es noch auf Lager?")).toBe(true);
    expect(isDynamicQuery("Quel est le prix ?")).toBe(true);
    expect(isDynamicQuery("Est-ce en rupture de stock ?")).toBe(true);
    expect(isDynamicQuery("¿Cuál es el precio?")).toBe(true);
    expect(isDynamicQuery("¿Está agotado?")).toBe(true);
    expect(isDynamicQuery("Iski kimat kya hai?")).toBe(true);
    expect(isDynamicQuery("Kitne ka hai bhai?")).toBe(true);
    expect(isDynamicAnswer("It costs Rs. 1,499 today.")).toBe(true);
    expect(isDynamicAnswer("Price is 500 rupees.")).toBe(true);
    expect(isDynamicAnswer("Sorry, this item is sold out.")).toBe(true);
  });

  it("H7: never caches an answer built from live price or stock data", async () => {
    const res = await saveCachedAnswer({
      shopId: "nonexistent-shop",
      shopifyProductId: "prod-1",
      questionHash: "hash-1",
      originalQuestion: "Tell me about this item",
      answerText: "It is ready to ship.",
      usedLivePriceOrStock: true,
    });
    expect(res).toBeNull();
  });

  it("H5: does not discard merchant-approved answers containing prices", async () => {
    // When isMerchantApproved is true, it should not be rejected by isDynamicAnswer
    expect(
      isDynamicAnswer("Our flat rate is $10.", { isMerchantApproved: true } as never),
    ).toBe(false);
  });
});
