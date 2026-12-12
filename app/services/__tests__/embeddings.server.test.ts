import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const embedContentMock = vi.hoisted(() => vi.fn());

vi.mock("../../db.server", () => ({ default: {} }));
vi.mock("@google/genai", () => ({
  GoogleGenAI: vi.fn().mockImplementation(function () {
    return {
      models: {
        embedContent: embedContentMock,
      },
    };
  }),
}));

import { generateEmbedding, toPgVectorLiteral } from "../embeddings.server";

describe("embeddings.server", () => {
  const origKey = process.env.GEMINI_API_KEY;
  const origModel = process.env.GEMINI_EMBEDDING_MODEL;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    if (origKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = origKey;

    if (origModel === undefined) delete process.env.GEMINI_EMBEDDING_MODEL;
    else process.env.GEMINI_EMBEDDING_MODEL = origModel;
  });

  it("formats pgvector literal cleanly", () => {
    expect(toPgVectorLiteral([0.1, -0.25, Number.NaN])).toBe("[0.1,-0.25,0]");
  });

  it("returns null when GEMINI_API_KEY is missing", async () => {
    delete process.env.GEMINI_API_KEY;
    expect(await generateEmbedding("waterproof trekking boots")).toBeNull();
  });

  it("calls gemini-embedding-2 with outputDimensionality 768", async () => {
    process.env.GEMINI_API_KEY = "test_key";
    delete process.env.GEMINI_EMBEDDING_MODEL;
    const vec768 = Array.from({ length: 768 }, (_, i) => (i === 0 ? 1 : 0));
    embedContentMock.mockResolvedValue({ embeddings: [{ values: vec768 }] });

    const result = await generateEmbedding("waterproof trekking boots");

    expect(embedContentMock).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "gemini-embedding-2",
        config: { outputDimensionality: 768 },
      }),
    );
    expect(result).toHaveLength(768);
  });

  it("rejects non-768 vectors with a dimension mismatch error", async () => {
    process.env.GEMINI_API_KEY = "test_key";
    embedContentMock.mockResolvedValue({
      embeddings: [{ values: [0.1, 0.2, 0.3] }],
    });

    await expect(generateEmbedding("size chart")).rejects.toThrow(
      /expected 768, got 3/,
    );
  });

  it("L2-normalizes 768-dim vectors when overridden to gemini-embedding-001", async () => {
    process.env.GEMINI_API_KEY = "test_key";
    process.env.GEMINI_EMBEDDING_MODEL = "gemini-embedding-001";
    const vec768 = Array.from({ length: 768 }, (_, i) => (i < 2 ? 3 : 0));
    embedContentMock.mockResolvedValue({ embeddings: [{ values: vec768 }] });

    const result = await generateEmbedding("normalized query");
    expect(result).toHaveLength(768);
    const norm = Math.sqrt((result ?? []).reduce((s, v) => s + v * v, 0));
    expect(norm).toBeCloseTo(1, 5);
  });
});
