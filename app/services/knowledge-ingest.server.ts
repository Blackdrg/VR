import { GoogleGenAI } from "@google/genai";
import prisma from "../db.server";
import { getGeminiPrimaryModel } from "./ai.server";
import { generateEmbedding, toPgVectorLiteral } from "./embeddings.server";

export function chunkMarkdown(
  markdown: string,
  maxChars = 1600,
  overlap = 200,
): string[] {
  const chunks: string[] = [];
  let start = 0;
  while (start < markdown.length) {
    const slice = markdown.slice(start, start + maxChars).trim();
    if (slice) chunks.push(slice);
    start += Math.max(1, maxChars - overlap);
  }
  return chunks;
}

/**
 * Syncs Judge.me reviews for one product into a compact, grounded consensus chunk.
 */
export async function syncJudgeMeProductReviews(params: {
  tenantId: string;
  productId: string;
  externalProductId: string;
  shopDomain: string;
  apiToken: string;
}) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "your_gemini_api_key_here") {
    throw new Error("GEMINI_API_KEY is required to summarize reviews.");
  }

  const url = new URL("https://judge.me/api/v1/reviews");
  url.searchParams.set("api_token", params.apiToken);
  url.searchParams.set("shop_domain", params.shopDomain);
  url.searchParams.set("external_id", params.externalProductId);
  url.searchParams.set("per_page", "50");

  const res = await fetch(url);
  if (!res.ok) throw new Error(`Judge.me API ${res.status}`);
  const { reviews } = (await res.json()) as {
    reviews: Array<{
      rating: number;
      title: string;
      body: string;
      curated: string;
    }>;
  };

  const published = (reviews ?? []).filter(
    (r) => r.curated === "ok" && r.body?.trim(),
  );
  if (published.length === 0) return { stored: false };

  const rawBlock = published
    .map((r) => `[${r.rating}/5] ${r.title}: ${r.body}`)
    .join("\n")
    .slice(0, 12_000);

  const ai = new GoogleGenAI({ apiKey });
  const summaryRes = await ai.models.generateContent({
    model: getGeminiPrimaryModel(),
    contents: `Summarize these ${published.length} verified customer reviews into a concise factual digest covering: 1) Fit & sizing feedback, 2) Material/durability feedback, 3) Common praise, 4) Common complaints. Quote no PII.\n\n${rawBlock}`,
  });

  const digest = `Verified Customer Review Consensus (${published.length} reviews):\n${summaryRes.text ?? ""}`;
  const vector = await generateEmbedding(digest);

  await prisma.knowledgeChunk.deleteMany({
    where: {
      tenantId: params.tenantId,
      productId: params.productId,
      source: "JUDGEME_REVIEW",
    },
  });

  const created = await prisma.knowledgeChunk.create({
    data: {
      tenantId: params.tenantId,
      productId: params.productId,
      source: "JUDGEME_REVIEW",
      sourceRef: params.externalProductId,
      content: digest,
    },
  });

  if (vector) {
    const literal = toPgVectorLiteral(vector);
    await prisma
      .$executeRaw`UPDATE "KnowledgeChunk" SET "embedding" = ${literal}::vector WHERE id = ${created.id}`
      .catch(() => {});
  }

  return { stored: true, id: created.id };
}

/**
 * Ingests a merchant-uploaded PDF manual or size chart (preserving tables via Gemini).
 */
export async function ingestMerchantPdf(params: {
  tenantId: string;
  productId?: string | null;
  filename: string;
  pdfBuffer: Buffer;
}) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "your_gemini_api_key_here") {
    throw new Error("GEMINI_API_KEY is required for PDF ingestion.");
  }

  const ai = new GoogleGenAI({ apiKey });
  const extracted = await ai.models.generateContent({
    model: getGeminiPrimaryModel(),
    contents: [
      {
        inlineData: {
          mimeType: "application/pdf",
          data: params.pdfBuffer.toString("base64"),
        },
      },
      "Extract all factual text, care instructions, specifications, and size charts as clean Markdown. Preserve all tables accurately.",
    ],
  });

  const chunks = chunkMarkdown(extracted.text ?? "");
  await prisma.knowledgeChunk.deleteMany({
    where: {
      tenantId: params.tenantId,
      sourceRef: params.filename,
      source: "PDF_MANUAL",
    },
  });

  for (const chunk of chunks) {
    const created = await prisma.knowledgeChunk.create({
      data: {
        tenantId: params.tenantId,
        productId: params.productId ?? null,
        source: "PDF_MANUAL",
        sourceRef: params.filename,
        content: chunk,
      },
    });
    const vector = await generateEmbedding(chunk);
    if (vector) {
      const literal = toPgVectorLiteral(vector);
      await prisma
        .$executeRaw`UPDATE "KnowledgeChunk" SET "embedding" = ${literal}::vector WHERE id = ${created.id}`
        .catch(() => {});
    }
  }

  return { chunksStored: chunks.length };
}

/**
 * Ingests a product or storewide size chart (Markdown/CSV/plain text) into KnowledgeChunk (SIZE_CHART).
 */
export async function ingestSizeChart(params: {
  tenantId: string;
  productId?: string | null;
  title: string;
  content: string;
}): Promise<{ chunksStored: number }> {
  const chunks = chunkMarkdown(params.content.trim());
  for (let i = 0; i < chunks.length; i++) {
    const chunkText = chunks[i];
    const vec = await generateEmbedding(chunkText);
    const created = await prisma.knowledgeChunk.create({
      data: {
        tenantId: params.tenantId,
        productId: params.productId ?? null,
        source: "SIZE_CHART",
        sourceRef: `${params.title} (Part ${i + 1})`,
        content: chunkText,
      },
    });
    if (vec) {
      const literal = toPgVectorLiteral(vec);
      await prisma
        .$executeRaw`UPDATE "KnowledgeChunk" SET "embedding" = ${literal}::vector WHERE id = ${created.id}`
        .catch(() => {});
    }
  }
  return { chunksStored: chunks.length };
}

/**
 * Summarizes and ingests pasted/exported Loox reviews into KnowledgeChunk (LOOX_REVIEW).
 */
export async function ingestLooxReviews(params: {
  tenantId: string;
  productId: string;
  reviewsText: string;
  sourceRef?: string;
}): Promise<{ stored: boolean }> {
  const cleaned = params.reviewsText.trim().slice(0, 12_000);
  if (!cleaned) return { stored: false };

  let summary = cleaned.slice(0, 1500);
  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey && !apiKey.includes("your_gemini")) {
    try {
      const ai = new GoogleGenAI({ apiKey });
      const res = await ai.models.generateContent({
        model: getGeminiPrimaryModel(),
        contents: `Summarize these Loox customer reviews into a concise, factual consensus covering sizing/fit, material quality, durability, and common complaints. Do not invent facts:\n\n${cleaned}`,
        config: { temperature: 0.1, maxOutputTokens: 400 },
      });
      if (res.text?.trim()) {
        summary = res.text.trim();
      }
    } catch {
      // Fallback to truncated raw reviews
    }
  }

  const vec = await generateEmbedding(summary);
  const created = await prisma.knowledgeChunk.create({
    data: {
      tenantId: params.tenantId,
      productId: params.productId,
      source: "LOOX_REVIEW",
      sourceRef: params.sourceRef || `loox:${params.productId}`,
      content: summary,
    },
  });

  if (vec) {
    const literal = toPgVectorLiteral(vec);
    await prisma
      .$executeRaw`UPDATE "KnowledgeChunk" SET "embedding" = ${literal}::vector WHERE id = ${created.id}`
      .catch(() => {});
  }

  return { stored: true };
}

/**
 * Retrieves top-3 relevant review/PDF chunks via pgvector cosine similarity.
 */
export async function retrieveKnowledgeContext(
  tenantId: string,
  productId: string | null,
  question: string,
): Promise<Array<{ source: string; sourceRef: string; content: string }>> {
  const queryVec = await generateEmbedding(question);
  if (!queryVec) return [];

  const literal = toPgVectorLiteral(queryVec);
  try {
    return await prisma.$queryRaw<
      Array<{ source: string; sourceRef: string; content: string }>
    >`
      SELECT source, "sourceRef", content
      FROM "KnowledgeChunk"
      WHERE "tenantId" = ${tenantId}
        AND ("productId" IS NULL OR "productId" = ${productId})
        AND embedding IS NOT NULL
        AND 1 - (embedding <=> ${literal}::vector) > 0.72
      ORDER BY embedding <=> ${literal}::vector
      LIMIT 3
    `;
  } catch {
    return [];
  }
}
