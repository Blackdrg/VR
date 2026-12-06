import { describe, expect, it, vi } from "vitest";

vi.mock("../../db.server", () => ({ default: {} }));

import { generateEmbedding, toPgVectorLiteral } from "../embeddings.server";

describe("embeddings.server", () => {
  it("formats pgvector literal cleanly", () => {
    expect(toPgVectorLiteral([0.1, -0.25, Number.NaN])).toBe("[0.1,-0.25,0]");
  });

  it("returns null when GEMINI_API_KEY is missing", async () => {
    delete process.env.GEMINI_API_KEY;
    expect(await generateEmbedding("waterproof trekking boots")).toBeNull();
  });
});
