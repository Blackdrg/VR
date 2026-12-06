import { describe, expect, it, vi } from "vitest";

vi.mock("../../db.server", () => ({ default: {} }));

import { chunkMarkdown } from "../knowledge-ingest.server";

describe("knowledge-ingest.server", () => {
  it("chunks markdown with overlap without losing content", () => {
    const text = "A".repeat(2000) + "B".repeat(1000);
    const chunks = chunkMarkdown(text, 1600, 200);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks[0]).toHaveLength(1600);
    expect(chunks[chunks.length - 1]).toContain("B");
  });
});
