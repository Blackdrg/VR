import { describe, expect, it, vi } from "vitest";

vi.mock("../../db.server", () => ({ default: {} }));

import { hashQuestion, normalizeQuestion } from "../cache.server";

describe("normalizeQuestion", () => {
  it("lowercases, strips punctuation, and collapses whitespace", () => {
    expect(normalizeQuestion("  Does this ship to Canada?!  ")).toBe(
      "does this ship to canada",
    );
    expect(normalizeQuestion("does this   ship to canada")).toBe(
      "does this ship to canada",
    );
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
});
