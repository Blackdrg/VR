import prisma from "../db.server";

export type KnowledgeSourceType =
  | "PRODUCT"
  | "VARIANT"
  | "SIZE_CHART"
  | "POLICY"
  | "PAGE"
  | "PDF"
  | "REVIEW"
  | "VERIFIED_QA";

export interface KnowledgeChunkInput {
  id?: string;
  tenantId: string;
  productId?: string | null;
  sourceType: KnowledgeSourceType;
  sourceId: string;
  title: string;
  snippet: string;
}

export interface RetrievedCitation {
  sourceType: string;
  sourceId: string;
  snippet: string;
  rrfScore: number;
}

export async function indexKnowledgeChunk(chunk: KnowledgeChunkInput) {
  const content = `${chunk.title}\n${chunk.snippet}`.trim();
  return prisma.knowledgeChunk.create({
    data: {
      ...(chunk.id ? { id: chunk.id } : {}),
      tenantId: chunk.tenantId,
      productId: chunk.productId ?? null,
      source: chunk.sourceType,
      sourceRef: chunk.sourceId,
      content,
    },
  });
}

export async function clearTenantKnowledge(tenantId: string) {
  return prisma.knowledgeChunk.deleteMany({ where: { tenantId } });
}

function keywordScore(text: string, queryTokens: string[]): number {
  if (queryTokens.length === 0) return 0;
  const lower = text.toLowerCase();
  let hits = 0;
  for (const tok of queryTokens) {
    if (lower.includes(tok)) hits += 1;
  }
  return hits / queryTokens.length;
}

/**
 * Unified Hybrid RAG over Postgres `KnowledgeChunk` using Reciprocal Rank Fusion (RRF),
 * strictly scoped by `tenantId`.
 */
export async function hybridRetrieve(params: {
  tenantId: string;
  query: string;
  topK?: number;
}): Promise<RetrievedCitation[]> {
  const chunks = await prisma.knowledgeChunk.findMany({
    where: { tenantId: params.tenantId },
    select: {
      id: true,
      source: true,
      sourceRef: true,
      content: true,
      createdAt: true,
    },
    take: 200,
    orderBy: { createdAt: "desc" },
  });
  if (chunks.length === 0) return [];

  const queryTokens = params.query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2);

  const keywordRanked = [...chunks]
    .map((c) => ({
      id: c.id,
      kw: keywordScore(c.content, queryTokens),
    }))
    .sort((a, b) => b.kw - a.kw);

  const kwRankMap = new Map<string, number>();
  keywordRanked.forEach((item, i) => kwRankMap.set(item.id, i + 1));

  const K = 60;
  const scored: RetrievedCitation[] = chunks.map((c, idx) => {
    const kRank = kwRankMap.get(c.id) ?? chunks.length + 1;
    const recencyRank = idx + 1;
    const baseRrf = 1 / (K + kRank) + 1 / (K + recencyRank);
    const verifiedBoost = c.source === "VERIFIED_QA" ? 1.25 : 1.0;
    return {
      sourceType: c.source,
      sourceId: c.sourceRef,
      snippet: c.content,
      rrfScore: baseRrf * verifiedBoost,
    };
  });

  scored.sort((a, b) => b.rrfScore - a.rrfScore);
  return scored.slice(0, params.topK ?? 5);
}

export function computeCalibratedConfidence(params: {
  topRrfScore: number;
  wasFallback: boolean;
  citationCount: number;
  threshold?: number;
}): { confidenceScore: number; needsHumanReview: boolean } {
  if (params.wasFallback || params.citationCount === 0) {
    return { confidenceScore: 0.15, needsHumanReview: true };
  }
  const normalized = Math.min(1, Math.max(0.2, params.topRrfScore * 25));
  const threshold = params.threshold ?? 0.55;
  return {
    confidenceScore: Number(normalized.toFixed(2)),
    needsHumanReview: normalized < threshold,
  };
}

/**
 * Active Learning Flywheel: persists merchant-approved Q&A as a high-priority
 * VERIFIED_QA chunk in Postgres `KnowledgeChunk`.
 */
export async function recordVerifiedQaChunk(params: {
  tenantId: string;
  question: string;
  approvedAnswer: string;
  sourceId: string;
}) {
  return indexKnowledgeChunk({
    tenantId: params.tenantId,
    sourceType: "VERIFIED_QA",
    sourceId: params.sourceId,
    title: params.question,
    snippet: params.approvedAnswer,
  });
}
