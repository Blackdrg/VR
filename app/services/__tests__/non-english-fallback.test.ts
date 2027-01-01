import { describe, expect, it } from "vitest";
import { detectFallbackAnswer } from "../ai.server";

describe("Non-English fallback detection", () => {
  it("recognizes [NOT_ANSWERED] marker in non-English replies and strips it", () => {
    const res = detectFallbackAnswer(
      "[NOT_ANSWERED] क्षमा करें, यह जानकारी यहाँ उपलब्ध नहीं है।",
    );
    expect(res.wasFallback).toBe(true);
    expect(res.text).toBe("क्षमा करें, यह जानकारी यहाँ उपलब्ध नहीं है।");
  });

  it("returns wasFallback: false for normal answered replies", () => {
    const res = detectFallbackAnswer("Yes, this shirt is 100% cotton.");
    expect(res.wasFallback).toBe(false);
    expect(res.text).toBe("Yes, this shirt is 100% cotton.");
  });
});
