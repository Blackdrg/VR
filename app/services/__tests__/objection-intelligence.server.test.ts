import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
}));

vi.mock("../../db.server", () => ({
  default: {
    questionLog: { findMany: mocks.findMany },
  },
}));

import { buildObjectionReport } from "../objection-intelligence.server";

describe("objection-intelligence.server", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("clusters anonymised questions into themes with PDP patch suggestions", async () => {
    mocks.findMany.mockResolvedValue([
      {
        questionText: "Will size XL fit someone 5'10? Email me at a@b.com",
        wasFallback: true,
        helpfulVote: null,
      },
      {
        questionText: "Does this support 220V?",
        wasFallback: false,
        helpfulVote: -1,
      },
    ]);

    const report = await buildObjectionReport("shop1");
    expect(report.analyzedQuestions).toBe(2);
    expect(report.clusters[0].theme).toBe("sizing_fit");
    expect(report.clusters[0].fallbackCount).toBe(1);
    expect(report.clusters[0].sampleQuestions[0]).toContain("[EMAIL]");
    expect(report.clusters[1].theme).toBe("compatibility_specs");
    expect(report.clusters[1].negativeVoteCount).toBe(1);
  });

  it("clusters non-English shopper questions into matching themes", async () => {
    mocks.findMany.mockResolvedValue([
      {
        questionText: "Wie fällt die Größe aus?",
        wasFallback: false,
        helpfulVote: null,
      },
      {
        questionText: "क्या यह वाटरप्रूफ है?",
        wasFallback: false,
        helpfulVote: null,
      },
      {
        questionText: "配送に何日かかりますか？",
        wasFallback: false,
        helpfulVote: null,
      },
    ]);

    const report = await buildObjectionReport("shop1");
    const themes = report.clusters.map((c) => c.theme);
    expect(themes).toContain("sizing_fit");
    expect(themes).toContain("durability_care");
    expect(themes).toContain("shipping_delivery");
    expect(themes).not.toContain("general");
  });
});
