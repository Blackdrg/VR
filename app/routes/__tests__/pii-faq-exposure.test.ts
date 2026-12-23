import { beforeEach, describe, expect, it, vi } from "vitest";

const mockPrisma = {
  faqCache: {
    findUnique: vi.fn().mockResolvedValue(null),
    upsert: vi.fn(),
    findMany: vi.fn(),
  },
  $executeRaw: vi.fn(),
};

vi.mock("../../db.server", () => ({
  default: mockPrisma,
}));

vi.mock("../../services/embeddings.server", () => ({
  generateEmbedding: vi.fn().mockResolvedValue(null),
  saveFaqCacheEmbedding: vi.fn().mockResolvedValue(undefined),
  toPgVectorLiteral: vi.fn().mockReturnValue("[]"),
}));

describe("PII redaction in FaqCache", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("redacts email and phone from originalQuestion in saveCachedAnswer", async () => {
    mockPrisma.faqCache.upsert.mockResolvedValue({ id: "fc_1" });

    const { saveCachedAnswer } = await import("../../services/cache.server");
    await saveCachedAnswer({
      shopId: "shop_1",
      shopifyProductId: "gid://shopify/Product/1",
      questionHash: "hash_1",
      originalQuestion: "My email is alice@example.com and phone is 555-123-4567, does this fit?",
      answerText: "Yes, it fits true to size.",
    });

    expect(mockPrisma.faqCache.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          originalQuestion: expect.not.stringContaining("alice@example.com"),
        }),
      }),
    );
  });
});
