import { afterAll, describe, expect, it } from "vitest";
import prisma from "../../db.server";
import {
  clearTenantKnowledge,
  computeCalibratedConfidence,
  hybridRetrieve,
  indexKnowledgeChunk,
  recordVerifiedQaChunk,
} from "../hybrid-rag.server";

describe("Phase 3: Persistent Postgres Hybrid RAG & Active Learning", () => {
  const suffix = Date.now();
  let tenantAId = "";
  let tenantBId = "";

  afterAll(async () => {
    if (tenantAId) await prisma.tenant.deleteMany({ where: { id: tenantAId } }).catch(() => {});
    if (tenantBId) await prisma.tenant.deleteMany({ where: { id: tenantBId } }).catch(() => {});
  });

  it("persists chunks in Postgres, enforces tenant isolation, and boosts VERIFIED_QA", async () => {
    const tA = await prisma.tenant.create({
      data: { name: `RagA ${suffix}`, publishableKey: `pk_raga_${suffix}` },
    });
    const tB = await prisma.tenant.create({
      data: { name: `RagB ${suffix}`, publishableKey: `pk_ragb_${suffix}` },
    });
    tenantAId = tA.id;
    tenantBId = tB.id;

    await clearTenantKnowledge(tenantAId);
    await clearTenantKnowledge(tenantBId);

    await indexKnowledgeChunk({
      tenantId: tenantAId,
      sourceType: "POLICY",
      sourceId: "pol-1",
      title: "Return Policy",
      snippet: "Damaged items can be returned within 30 days.",
    });
    await indexKnowledgeChunk({
      tenantId: tenantBId,
      sourceType: "POLICY",
      sourceId: "pol-2",
      title: "Tenant B Secret",
      snippet: "Damaged items are non-refundable.",
    });

    const resultsA = await hybridRetrieve({
      tenantId: tenantAId,
      query: "return damaged item",
    });
    expect(resultsA).toHaveLength(1);
    expect(resultsA[0].sourceId).toBe("pol-1");

    await recordVerifiedQaChunk({
      tenantId: tenantAId,
      question: "Is this jacket machine washable?",
      approvedAnswer: "Yes, machine wash cold on gentle cycle.",
      sourceId: "qa-1",
    });
    const resultsWithQa = await hybridRetrieve({
      tenantId: tenantAId,
      query: "machine washable jacket",
    });
    expect(resultsWithQa[0].sourceType).toBe("VERIFIED_QA");

    const conf = computeCalibratedConfidence({
      topRrfScore: resultsWithQa[0].rrfScore,
      wasFallback: false,
      citationCount: resultsWithQa.length,
    });
    expect(conf.needsHumanReview).toBe(false);
  });
});
