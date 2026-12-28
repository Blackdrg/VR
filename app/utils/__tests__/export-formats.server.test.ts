import { describe, expect, it } from "vitest";
import {
  buildPlainText,
  buildSimpleJpg,
  buildSimplePdf,
} from "../export-formats.server";

describe("export-formats.server", () => {
  it("builds a valid PDF-1.4 buffer", () => {
    const pdf = buildSimplePdf("Test Report", [{ question: "Waterproof?", count: 3 }]);
    const text = Buffer.from(pdf).toString("utf8");
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("Test Report");
    expect(text.trim().endsWith("%%EOF")).toBe(true);
  });

  it("builds a valid baseline JPEG (SOI + EOI markers)", () => {
    const jpg = buildSimpleJpg();
    expect(jpg[0]).toBe(0xff);
    expect(jpg[1]).toBe(0xd8);
    expect(jpg[jpg.length - 2]).toBe(0xff);
    expect(jpg[jpg.length - 1]).toBe(0xd9);
  });

  it("builds plain text export", () => {
    const txt = buildPlainText("Questions", [{ q: "Size?" }]);
    expect(txt).toContain("Questions");
    expect(txt).toContain('{"q":"Size?"}');
  });
});
