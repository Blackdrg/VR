import { describe, expect, it, vi } from "vitest";

const mockFindUnique = vi.fn().mockResolvedValue(null);
const mockQueryRaw = vi.fn().mockResolvedValue([]);
const mockTransaction = vi.fn();

vi.mock("../../db.server", () => ({
  default: {
    faqCache: {
      findUnique: (...args: unknown[]) => mockFindUnique(...args),
      update: vi.fn().mockResolvedValue({}),
    },
    $queryRaw: (...args: unknown[]) => mockQueryRaw(...args),
    $transaction: (...args: unknown[]) => mockTransaction(...args),
  },
}));

vi.mock("../embeddings.server", () => ({
  generateEmbedding: vi.fn().mockResolvedValue(null),
  saveFaqCacheEmbedding: vi.fn().mockResolvedValue(undefined),
  toPgVectorLiteral: vi.fn((v: number[]) => `[${v.join(",")}]`),
}));

import {
  buildScopedQuestionKey,
  hashQuestion,
  isDynamicQuery,
  lookupCachedAnswer,
  normalizeQuestion,
  shouldSkipFuzzyMatch,
} from "../cache.server";

describe("normalizeQuestion", () => {
  it("lowercases, strips punctuation, and collapses whitespace", () => {
    expect(normalizeQuestion("  Does this ship to Canada?!  ")).toBe(
      "does this ship to canada",
    );
    expect(normalizeQuestion("does this   ship to canada")).toBe(
      "does this ship to canada",
    );
  });

  it("preserves Unicode combining marks (\\p{M}) so distinct Hindi/Tamil questions do not collide", () => {
    // Hindi: "कम है" (is it less) vs "काम है" (is there work) — differ only by matra ा (\u093E, \p{M})
    expect(normalizeQuestion("कम है")).not.toBe(normalizeQuestion("काम है"));
    // Tamil: "கல்" (stone) vs "கால்" (leg) — differ by vowel sign ா (\u0BBE, \p{M}) and virama ் (\u0BCD, \p{M})
    expect(normalizeQuestion("கல்")).not.toBe(normalizeQuestion("கால்"));
  });
});

describe("hashQuestion", () => {
  it("produces identical SHA-256 hashes for equivalent normalized questions", () => {
    const a = hashQuestion(normalizeQuestion("Return policy?"));
    const b = hashQuestion(normalizeQuestion("  return policy!! "));
    expect(a).toBe(b);
    expect(a).toHaveLength(64);
  });

  it("produces different hashes for different questions", () => {
    expect(hashQuestion(normalizeQuestion("Return policy?"))).not.toBe(
      hashQuestion(normalizeQuestion("Shipping time?")),
    );
  });

  it("scopes cache keys by variantId when provided", () => {
    const base = normalizeQuestion("Is this in stock?");
    const k1 = hashQuestion(buildScopedQuestionKey(base, "111"));
    const k2 = hashQuestion(buildScopedQuestionKey(base, "222"));
    const k3 = hashQuestion(buildScopedQuestionKey(base, null));
    expect(k1).not.toBe(k2);
    expect(k1).not.toBe(k3);
  });
});

describe("fuzzy cache safety", () => {
  it("skips fuzzy/semantic matching for numbers, dimensions, size tokens, and negations", () => {
    expect(shouldSkipFuzzyMatch("Will this fit someone 5'10?")).toBe(true);
    expect(shouldSkipFuzzyMatch("Does it support 220V?")).toBe(true);
    expect(shouldSkipFuzzyMatch("Is size XL in stock?")).toBe(true);
    expect(shouldSkipFuzzyMatch("Is it not safe when pregnant?")).toBe(true);
    expect(shouldSkipFuzzyMatch("Is this unsafe for kids?")).toBe(true);
    expect(shouldSkipFuzzyMatch("Kya yeh waterproof nahi hai?")).toBe(true);
    expect(shouldSkipFuzzyMatch("क्या यह सुरक्षित नहीं है?")).toBe(true);
    expect(shouldSkipFuzzyMatch("What is your return policy?")).toBe(false);
  });

  it("does not fall back to pg_trgm when embeddings are unavailable", async () => {
    mockQueryRaw.mockClear();
    const res = await lookupCachedAnswer("shop-1", "prod-1", "Is this safe?");
    expect(res.hit).toBe(false);
    expect(mockQueryRaw).not.toHaveBeenCalled();
  });

  it("skips semantic embedding match for negations and similar model names with numbers", async () => {
    mockTransaction.mockClear();
    const negRes = await lookupCachedAnswer("shop-1", "prod-1", "Is this not safe for pregnant women?");
    expect(negRes.hit).toBe(false);
    expect(mockTransaction).not.toHaveBeenCalled();

    const modelRes = await lookupCachedAnswer("shop-1", "prod-1", "Does it fit iPhone 15?");
    expect(modelRes.hit).toBe(false);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("classifies dynamic stock/price/discount queries to bypass cache", () => {
    expect(isDynamicQuery("Is size M in stock right now?")).toBe(true);
    expect(isDynamicQuery("What is the current price?")).toBe(true);
    expect(isDynamicQuery("Any discount code available?")).toBe(true);
    expect(isDynamicQuery("What material is this jacket made of?")).toBe(false);
  });
});
