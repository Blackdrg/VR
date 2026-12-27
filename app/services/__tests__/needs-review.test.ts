import { afterAll, beforeAll, describe, expect, it } from "vitest";
import prisma from "../../db.server";
import { hashQuestion, lookupCachedAnswer, normalizeQuestion } from "../cache.server";

describe("B3: needsReview replies must not be served to shoppers", () => {
  const shopDomain = `b3-review-${Date.now()}.myshopify.com`;
  let shopId = "";
  const question = "Is this jacket waterproof?";

  beforeAll(async () => {
    const shop = await prisma.shop.create({
      data: { shopDomain },
    });
    shopId = shop.id;

    await prisma.faqCache.create({
      data: {
        shopId,
        shopifyProductId: "prod-b3-1",
        questionHash: hashQuestion(normalizeQuestion(question)),
        originalQuestion: question,
        answerText: "Draft unreviewed helpdesk reply",
        isPinned: false,
        needsReview: true,
        hitCount: 5,
      },
    });
  });

  afterAll(async () => {
    if (shopId) {
      await prisma.faqCache.deleteMany({ where: { shopId } });
      await prisma.shop.delete({ where: { id: shopId } });
    }
  });

  it("blocks needsReview=true in lookupCachedAnswer (exact/semantic/fuzzy)", async () => {
    const hit = await lookupCachedAnswer(shopId, "prod-b3-1", question);
    expect(hit.hit).toBe(false);
  });
});
