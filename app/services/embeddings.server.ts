import { createHash } from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import prisma from "../db.server";
import { isStressMockExternal } from "../utils/stress-mock.server";

export const DEFAULT_GEMINI_EMBEDDING_MODEL = "gemini-embedding-2";
export const EXPECTED_EMBEDDING_DIM = 768;
const EMBEDDING_TIMEOUT_MS = 3000;

export function getGeminiEmbeddingModel(): string {
  return process.env.GEMINI_EMBEDDING_MODEL || DEFAULT_GEMINI_EMBEDDING_MODEL;
}

function l2Normalize(values: number[]): number[] {
  let sumSq = 0;
  for (const v of values) {
    if (Number.isFinite(v)) sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (norm === 0) return values;
  return values.map((v) => (Number.isFinite(v) ? v / norm : 0));
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`Embedding timed out after ${ms}ms`)),
        ms,
      );
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/**
 * Generates a 768-dimension embedding vector via Google Gemini for semantic
 * catalog search. Returns null when GEMINI_API_KEY is not configured.
 */
export async function generateEmbedding(
  text: string,
): Promise<number[] | null> {
  if (isStressMockExternal()) {
    const delayMs = Number(process.env.STRESS_MOCK_EMBED_MS ?? 15);
    if (delayMs > 0) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
    const digest = createHash("sha256").update(text).digest();
    const raw: number[] = new Array(EXPECTED_EMBEDDING_DIM);
    for (let i = 0; i < EXPECTED_EMBEDDING_DIM; i += 1) {
      const byte = digest[i % digest.length] ?? 0;
      raw[i] = ((byte / 255) * 2 - 1) * (1 + (i % 7) * 0.05);
    }
    return l2Normalize(raw);
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "your_gemini_api_key_here" || !text.trim()) {
    return null;
  }

  const model = getGeminiEmbeddingModel();
  let values: number[] | undefined;
  try {
    const ai = new GoogleGenAI({ apiKey });
    const res = await withTimeout(
      ai.models.embedContent({
        model,
        contents: text.slice(0, 4000),
        config: { outputDimensionality: EXPECTED_EMBEDDING_DIM },
      }),
      EMBEDDING_TIMEOUT_MS,
    );
    values = res.embeddings?.[0]?.values;
  } catch {
    return null;
  }

  if (!Array.isArray(values) || values.length === 0) {
    return null;
  }

  if (values.length !== EXPECTED_EMBEDDING_DIM) {
    throw new Error(
      `Embedding dimension mismatch: expected ${EXPECTED_EMBEDDING_DIM}, got ${values.length}`,
    );
  }

  return model === "gemini-embedding-001" ? l2Normalize(values) : values;
}

export function toPgVectorLiteral(values: number[]): string {
  return `[${values.map((v) => (Number.isFinite(v) ? v : 0)).join(",")}]`;
}

export async function saveProductEmbedding(
  productContextId: string,
  text: string,
): Promise<boolean> {
  try {
    const vector = await generateEmbedding(text);
    if (!vector) return false;
    const literal = toPgVectorLiteral(vector);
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
  try {
    const vector = await generateEmbedding(text);
    if (!vector) return false;
    const literal = toPgVectorLiteral(vector);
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
