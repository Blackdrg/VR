import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const generateContentMock = vi.hoisted(() => vi.fn());

vi.mock("@google/genai", () => ({
  GoogleGenAI: vi.fn().mockImplementation(function () {
    return {
      models: {
        generateContent: generateContentMock,
      },
    };
  }),
}));

import {
  buildContextPrompt,
  extractBestContextSnippet,
  generateGroundedAnswer,
  resolveMaxOutputTokens,
} from "../ai.server";

describe("ai.server", () => {
  const originalKey = process.env.GEMINI_API_KEY;
  const originalPrimary = process.env.GEMINI_PRIMARY_MODEL;
  const originalFallback = process.env.GEMINI_FALLBACK_MODEL;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
    if (originalPrimary === undefined) delete process.env.GEMINI_PRIMARY_MODEL;
    else process.env.GEMINI_PRIMARY_MODEL = originalPrimary;
    if (originalFallback === undefined) delete process.env.GEMINI_FALLBACK_MODEL;
    else process.env.GEMINI_FALLBACK_MODEL = originalFallback;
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

  it("raises maxOutputTokens for non-English locales and non-ASCII questions", () => {
    expect(resolveMaxOutputTokens("en", "Is this waterproof?")).toBe(250);
    expect(resolveMaxOutputTokens("en-US", "What is the weight?")).toBe(250);
    expect(resolveMaxOutputTokens("hi", "Kya yeh waterproof hai?")).toBe(480);
    expect(resolveMaxOutputTokens("ja-JP", "防水ですか？")).toBe(480);
    expect(resolveMaxOutputTokens(undefined, "Größe und Passform?")).toBe(480);
    expect(resolveMaxOutputTokens(undefined, "क्या यह वाटरप्रूफ है?")).toBe(480);
  });

  it("allocates separate character budgets so long product specs do not truncate policies or knowledge", () => {
    const prompt = buildContextPrompt({
      question: "What is the return policy?",
      productTitle: "Heavy Jacket",
      productDescription: "A".repeat(4000),
      variantsSummary: "L / Black",
      customInstructions: "Always mention 30-day free returns.",
      refundPolicy: "Returns accepted within 30 days unworn.",
      storePagesContext: "Size guide: L fits chest 42 inches.",
      supportEmail: "help@example.com",
    });

    expect(prompt).toContain("Always mention 30-day free returns.");
    expect(prompt).toContain("Returns accepted within 30 days unworn.");
    expect(prompt).toContain("Size guide: L fits chest 42 inches.");
  });

  it("extracts best matching context snippet for graceful degradation", () => {
    const snippet = extractBestContextSnippet({
      question: "How long does international shipping take?",
      productTitle: "Backpack",
      productDescription: "Durable canvas.",
      variantsSummary: "Black",
      shippingPolicy:
        "Domestic orders ship in 1-2 days. International shipping takes 7-10 business days via DHL.",
      supportEmail: "help@example.com",
    });

    expect(snippet).toContain("International shipping takes 7-10 business days");
  });

  it("respects custom GEMINI_PRIMARY_MODEL and GEMINI_FALLBACK_MODEL env overrides", async () => {
    process.env.GEMINI_API_KEY = "test_key";
    process.env.GEMINI_PRIMARY_MODEL = "gemini-custom-primary";
    process.env.GEMINI_FALLBACK_MODEL = "gemini-custom-fallback";

    generateContentMock
      .mockRejectedValueOnce(new Error("primary down"))
      .mockResolvedValueOnce({
        text: "Yes, this backpack is water-resistant.",
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 8 },
      });

    const result = await generateGroundedAnswer({
      question: "Is it water-resistant?",
      productTitle: "Backpack",
      productDescription: "Water-resistant canvas.",
      variantsSummary: "Black",
      supportEmail: "help@example.com",
    });

    expect(generateContentMock).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ model: "gemini-custom-primary" }),
    );
    expect(generateContentMock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ model: "gemini-custom-fallback" }),
    );
    expect(result.model).toBe("gemini-custom-fallback");
  });

  it("returns support-contact fallback with wasFallback true when Gemini fails", async () => {
    process.env.GEMINI_API_KEY = "real-test-key";
    generateContentMock.mockRejectedValue(new Error("API timeout"));

    const result = await generateGroundedAnswer({
      question: "How long does shipping take?",
      productTitle: "Canvas Backpack",
      productDescription: "Durable everyday backpack.",
      variantsSummary: "Black: USD 49.00 (In stock)",
      shippingPolicy: "Shipping takes 2 business days.",
      supportEmail: "help@example.com",
    });

    expect(result.wasFallback).toBe(true);
    expect(result.answer).toContain("help@example.com");
    expect(result.model).not.toBe("extractive-fallback");
  });
});
