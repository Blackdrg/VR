import { describe, expect, it } from "vitest";
import { buildSystemPrompt } from "../ai.server";

describe("Widget & AI safety", () => {
  it("enforces strict grounding for fit, safety, and compatibility in buildSystemPrompt", () => {
    const prompt = buildSystemPrompt("support@store.test", true);
    expect(prompt).toContain("fit");
    expect(prompt).toContain("safety");
    expect(prompt).toContain("compatibility");
    expect(prompt).toContain("do not know");
  });
});
