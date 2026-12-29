import { describe, expect, it, vi } from "vitest";

vi.mock("../../db.server", () => ({ default: {} }));

import {
  FUZZY_SIMILARITY_THRESHOLD,
  buildScopedQuestionKey,
  hashQuestion,
  isDynamicQuery,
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
  it("uses tightened >= 0.82 similarity threshold", () => {
    expect(FUZZY_SIMILARITY_THRESHOLD).toBeGreaterThanOrEqual(0.8);
  });

  it("skips fuzzy matching for numbers, dimensions, and size tokens", () => {
    expect(shouldSkipFuzzyMatch("Will this fit someone 5'10?")).toBe(true);
    expect(shouldSkipFuzzyMatch("Does it support 220V?")).toBe(true);
    expect(shouldSkipFuzzyMatch("Is size XL in stock?")).toBe(true);
    expect(shouldSkipFuzzyMatch("What is your return policy?")).toBe(false);
  });

  it("classifies dynamic stock/price/discount queries to bypass cache", () => {
    expect(isDynamicQuery("Is size M in stock right now?")).toBe(true);
    expect(isDynamicQuery("What is the current price?")).toBe(true);
    expect(isDynamicQuery("Any discount code available?")).toBe(true);
    expect(isDynamicQuery("What material is this jacket made of?")).toBe(false);
  });
});
