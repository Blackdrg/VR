import { describe, expect, it } from "vitest";
import { maskPii } from "../pii-mask.server";

describe("maskPii", () => {
  it("masks emails and phone numbers", () => {
    const input =
      "Contact Alice.Smith+test@example.co.uk or +91 98765 43210 / (415) 555-1234 / 9876543210";
    const out = maskPii(input);
    expect(out).not.toContain("Alice.Smith+test@example.co.uk");
    expect(out).not.toContain("98765 43210");
    expect(out).not.toContain("415");
    expect(out).not.toContain("9876543210");
    expect(out).toContain("[REDACTED_EMAIL]");
    expect(out).toContain("[REDACTED_PHONE]");
  });

  it("preserves prices and product codes", () => {
    const input =
      "Is SKU-12345 or PROD-9876 (A123-456) on sale for $29.99 or ₹1,299.00 or €50?";
    expect(maskPii(input)).toBe(input);
  });
});
