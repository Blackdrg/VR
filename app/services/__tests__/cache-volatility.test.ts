import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  upsert: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("../../db.server", () => ({
  default: {
    faqCache: {
      findUnique: mocks.findUnique,
      upsert: mocks.upsert,
      update: vi.fn().mockReturnValue({ catch: vi.fn() }),
    },
    $transaction: mocks.transaction,
  },
}));

vi.mock("../ai.server", () => ({
  generateEmbedding: vi.fn().mockResolvedValue(null),
}));

import {
  isDynamicAnswer,
  isDynamicQuery,
  lookupCachedAnswer,
  saveCachedAnswer,
} from "../cache.server";

describe("T05 volatile query & answer cache bypass", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ["en", "How much is this?", true],
    ["en", "Is it on sale?", true],
    ["en", "What is the delivery date?", true],
    ["en", "Is it in stock?", true],
    ["en", "What material is the jacket made of?", false],
    ["hi", "इसकी कीमत क्या है?", true],
    ["hi", "क्या यह स्टॉक में उपलब्ध है?", true],
    ["hi", "क्या इसे मशीन में धो सकते हैं?", false],
    ["ar", "كم سعر هذا المنتج؟", true],
    ["ar", "هل يوجد خصم؟", true],
    ["ar", "هل القماش قطني؟", false],
    ["fr", "Quel est le prix ?", true],
    ["fr", "Est-ce en stock ?", true],
    ["fr", "Quelle est la matière ?", false],
    ["de", "Wie viel kostet das?", true],
    ["de", "Ist es auf Lager?", true],
    ["de", "Aus welchem Material besteht es?", false],
    ["es", "¿Cuánto cuesta?", true],
    ["es", "¿Está en oferta?", true],
    ["es", "¿De qué material está hecho?", false],
  ])("isDynamicQuery [%s] %s -> %s", (_lang, question, expected) => {
    expect(isDynamicQuery(question)).toBe(expected);
  });

  it.each([
    ["It costs $49.99 today.", true],
    ["There are 5 in stock.", true],
    ["Currently out of stock.", true],
    ["Price is ₹1,299.", true],
    ["It is made of 100% organic cotton.", false],
  ])("isDynamicAnswer %s -> %s", (answer, expected) => {
    expect(isDynamicAnswer(answer)).toBe(expected);
  });

  it("lookupCachedAnswer bypasses DB and semantic lookup for dynamic queries", async () => {
    const res = await lookupCachedAnswer("shop_1", "prod_1", "How much is this?");
    expect(res.hit).toBe(false);
    expect(res.bypassedDynamic).toBe(true);
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("saveCachedAnswer skips writing when question or answer is dynamic", async () => {
    const r1 = await saveCachedAnswer({
      shopId: "shop_1",
      shopifyProductId: "prod_1",
      questionHash: "h1",
      originalQuestion: "Is it on sale?",
      answerText: "Yes, 20% off.",
    });
    expect(r1).toBeNull();
    expect(mocks.upsert).not.toHaveBeenCalled();

    const r2 = await saveCachedAnswer({
      shopId: "shop_1",
      shopifyProductId: "prod_1",
      questionHash: "h2",
      originalQuestion: "Tell me about this item",
      answerText: "It is $29.99 and 3 in stock.",
    });
    expect(r2).toBeNull();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
});
