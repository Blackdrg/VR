import { describe, expect, it } from "vitest";
import {
  assertSupportedGeminiModel,
  DEFAULT_GEMINI_FALLBACK_MODEL,
  DEFAULT_GEMINI_PRIMARY_MODEL,
} from "../ai.server";

describe("B4: Gemini model lifecycle & retired model rejection", () => {
  it("defaults to gemini-3.5-flash-lite and gemini-3.8-flash", () => {
    expect(DEFAULT_GEMINI_PRIMARY_MODEL).toBe("gemini-3.5-flash-lite");
    expect(DEFAULT_GEMINI_FALLBACK_MODEL).toBe("gemini-3.8-flash");
  });

  it("rejects retired gemini-2.0-* and gemini-2.5-* models", () => {
    expect(() => assertSupportedGeminiModel("gemini-2.0-flash")).toThrow(/retired/i);
    expect(() => assertSupportedGeminiModel("gemini-2.0-flash-lite")).toThrow(/retired/i);
    expect(() => assertSupportedGeminiModel("gemini-2.5-flash")).toThrow(/retired/i);
    expect(() => assertSupportedGeminiModel("gemini-2.5-pro")).toThrow(/retired/i);
  });

  it("accepts gemini-3.5-flash-lite and gemini-3.8-flash", () => {
    expect(assertSupportedGeminiModel("gemini-3.5-flash-lite")).toBe("gemini-3.5-flash-lite");
    expect(assertSupportedGeminiModel("gemini-3.8-flash")).toBe("gemini-3.8-flash");
  });
});
