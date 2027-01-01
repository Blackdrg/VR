import { describe, expect, it } from "vitest";
import { retrieveRelevantPolicyPassages } from "../ai.server";

describe("Blocker 9: Policy passage retrieval instead of 600-char truncation", () => {
  it("retrieves relevant return policy passage beyond 600 characters", () => {
    const padding = "General store terms and conditions. ".repeat(30); // > 1000 chars
    const refundPolicy = `${padding}\n\nDamaged items may be returned within 30 days for a full refund with free return shipping.`;

    const retrieved = retrieveRelevantPolicyPassages(
      refundPolicy,
      "What is your return policy for damaged items?",
    );

    expect(retrieved).toContain("Damaged items may be returned within 30 days");
  });
});
