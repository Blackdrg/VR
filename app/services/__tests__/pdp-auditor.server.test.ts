import { describe, expect, it } from "vitest";
import {
  auditProductPageWithGemini,
  buildHeuristicAudit,
  validatePublicProductUrl,
} from "../pdp-auditor.server";

describe("pdp-auditor.server", () => {
  it("blocks private/localhost URLs and accepts public product URLs", () => {
    expect(validatePublicProductUrl("http://localhost:3000/test").ok).toBe(false);
    expect(validatePublicProductUrl("http://127.0.0.1/admin").ok).toBe(false);
    expect(validatePublicProductUrl("http://192.168.1.10/pdp").ok).toBe(false);
    expect(validatePublicProductUrl("http://10.0.0.5/pdp").ok).toBe(false);
    expect(validatePublicProductUrl("https://secret.internal/pdp").ok).toBe(false);

    const valid = validatePublicProductUrl("https://example-store.com/products/jacket");
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.url.hostname).toBe("example-store.com");
    }
  });

  it("buildHeuristicAudit returns 5 missing buying doubts", () => {
    const report = buildHeuristicAudit({
      url: "https://example-store.com/products/canvas-tote",
      title: "Canvas Tote Bag",
      price: "49.00",
      currency: "USD",
      imageUrl: null,
      description: "A durable everyday tote bag.",
      rawText: "Canvas Tote Bag $49.00 A durable everyday tote bag.",
      platformHint: "Shopify",
    });

    expect(report.missingDoubts).toHaveLength(5);
    expect(report.overallScore).toBeGreaterThanOrEqual(28);
    expect(report.overallScore).toBeLessThanOrEqual(88);
    expect(report.generatedBy).toBe("heuristic");
  });

  it("auditProductPageWithGemini falls back to heuristic when GEMINI_API_KEY is unset", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const report = await auditProductPageWithGemini({
        url: "https://example-store.com/products/mug",
        title: "Ceramic Mug",
        price: "24.00",
        currency: "USD",
        imageUrl: null,
        description: "Handcrafted mug.",
        rawText: "Ceramic Mug Handcrafted mug.",
        platformHint: "WooCommerce",
      });
      expect(report.missingDoubts).toHaveLength(5);
      expect(report.generatedBy).toBe("heuristic");
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }
  });
});
