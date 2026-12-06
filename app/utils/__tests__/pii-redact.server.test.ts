import { describe, expect, it } from "vitest";
import { redactPii } from "../pii-redact.server";

describe("redactPii", () => {
  it("redacts emails, phone numbers, and order numbers", () => {
    const raw =
      "Email me at buyer@example.com or call +91 98765 43210 about order #10452";
    const clean = redactPii(raw);
    expect(clean).not.toContain("buyer@example.com");
    expect(clean).not.toContain("98765");
    expect(clean).not.toContain("10452");
    expect(clean).toContain("[EMAIL]");
    expect(clean).toContain("[PHONE]");
    expect(clean).toContain("[ORDER_ID]");
  });

  it("preserves non-PII product specs like 220V or size 9", () => {
    const raw = "Does it support 220V and come in size 9?";
    expect(redactPii(raw)).toBe(raw);
  });
});
