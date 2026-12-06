import { GoogleGenAI } from "@google/genai";
import prisma from "../db.server";

const EMBEDDING_MODEL =
  process.env.GEMINI_EMBEDDING_MODEL || "text-embedding-004";

/**
 * Generates a 768-dimension embedding vector via Google Gemini for semantic
 * catalog search. Returns null when GEMINI_API_KEY is not configured.
 */
export async function generateEmbedding(
  text: string,
): Promise<number[] | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "your_gemini_api_key_here" || !text.trim()) {
    return null;
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const res = await ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: text.slice(0, 4000),
    });
    const values = res.embeddings?.[0]?.values;
    return Array.isArray(values) && values.length > 0 ? values : null;
  } catch {
    return null;
  }
}

export function toPgVectorLiteral(values: number[]): string {
  return `[${values.map((v) => (Number.isFinite(v) ? v : 0)).join(",")}]`;
}

export async function saveProductEmbedding(
  productContextId: string,
  text: string,
): Promise<boolean> {
  const vector = await generateEmbedding(text);
  if (!vector) return false;
  const literal = toPgVectorLiteral(vector);
  try {
    await prisma.$executeRaw`
      UPDATE "ProductContext"
      SET "embedding" = ${literal}::vector
      WHERE id = ${productContextId}
    `;
    return true;
  } catch {
    return false;
  }
}

export async function saveFaqCacheEmbedding(
  faqCacheId: string,
  text: string,
): Promise<boolean> {
  const vector = await generateEmbedding(text);
  if (!vector) return false;
  const literal = toPgVectorLiteral(vector);
  try {
    await prisma.$executeRaw`
      UPDATE "FaqCache"
      SET "embedding" = ${literal}::vector
      WHERE id = ${faqCacheId}
    `;
    return true;
  } catch {
    return false;
  }
}
