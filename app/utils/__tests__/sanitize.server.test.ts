import { describe, expect, it } from "vitest";
import { normalizeProductGid, stripHtml } from "../sanitize.server";

describe("stripHtml", () => {
  it("strips scripts, styles, tags, and decodes common entities", () => {
    const html =
      '<style>.x{}</style><script>alert(1)</script><p>100% Cotton &amp; Linen.<br/>Machine wash &quot;cold&quot;.</p>';
    expect(stripHtml(html)).toBe('100% Cotton & Linen.\nMachine wash "cold".');
  });

  it("truncates to maxLength with ellipsis", () => {
    const longText = "<p>" + "a".repeat(100) + "</p>";
    const result = stripHtml(longText, 20);
    expect(result.length).toBeLessThanOrEqual(20);
    expect(result.endsWith("...")).toBe(true);
  });

  it("returns empty string for null or undefined", () => {
    expect(stripHtml(null)).toBe("");
    expect(stripHtml(undefined)).toBe("");
  });
});

describe("normalizeProductGid", () => {
  it("converts numeric IDs to Shopify Product GIDs", () => {
    expect(normalizeProductGid("123456789")).toBe(
      "gid://shopify/Product/123456789",
    );
    expect(normalizeProductGid(98765)).toBe("gid://shopify/Product/98765");
  });

  it("preserves canonical Product GIDs", () => {
    const gid = "gid://shopify/Product/555";
    expect(normalizeProductGid(gid)).toBe(gid);
  });
});
