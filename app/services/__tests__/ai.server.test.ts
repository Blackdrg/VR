import { afterEach, describe, expect, it } from "vitest";
import { generateGroundedAnswer } from "../ai.server";

describe("ai.server", () => {
  const originalKey = process.env.GEMINI_API_KEY;

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalKey;
    }
  });

  it("returns grounded fallback when GEMINI_API_KEY is missing", async () => {
    delete process.env.GEMINI_API_KEY;

    const result = await generateGroundedAnswer({
      question: "Is this waterproof?",
      productTitle: "Canvas Backpack",
      productDescription: "Durable everyday backpack.",
      variantsSummary: "Black: USD 49.00 (In stock)",
      supportEmail: "help@example.com",
    });

    expect(result.wasFallback).toBe(true);
    expect(result.answer).toContain("help@example.com");
  });

  it("returns grounded fallback when GEMINI_API_KEY is placeholder", async () => {
    process.env.GEMINI_API_KEY = "your_gemini_api_key_here";

    const result = await generateGroundedAnswer({
      question: "What is the weight?",
      productTitle: "Travel Mug",
      productDescription: "Stainless steel mug.",
      variantsSummary: "Silver: USD 25.00 (In stock)",
      supportEmail: "care@example.com",
    });

    expect(result.wasFallback).toBe(true);
    expect(result.answer).toContain("care@example.com");
  });
});
