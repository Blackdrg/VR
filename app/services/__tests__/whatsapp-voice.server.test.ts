import { afterEach, describe, expect, it, vi } from "vitest";

const generateContentMock = vi.hoisted(() => vi.fn());

vi.mock("@google/genai", () => ({
  GoogleGenAI: vi.fn().mockImplementation(function () {
    return { models: { generateContent: generateContentMock } };
  }),
}));

vi.mock("../pdp-auditor.server", () => ({
  safeFetch: (...args: Parameters<typeof fetch>) => globalThis.fetch(...args),
}));

import { transcribeWhatsAppAudio } from "../whatsapp-voice.server";

describe("whatsapp-voice.server", () => {
  const origFlag = process.env.ENABLE_WHATSAPP_VOICE;
  const origKey = process.env.GEMINI_API_KEY;
  const origModel = process.env.GEMINI_PRIMARY_MODEL;

  afterEach(() => {
    if (origFlag === undefined) delete process.env.ENABLE_WHATSAPP_VOICE;
    else process.env.ENABLE_WHATSAPP_VOICE = origFlag;
    if (origKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = origKey;
    if (origModel === undefined) delete process.env.GEMINI_PRIMARY_MODEL;
    else process.env.GEMINI_PRIMARY_MODEL = origModel;
    vi.restoreAllMocks();
  });

  it("uses configured GEMINI_PRIMARY_MODEL when transcribing audio", async () => {
    process.env.ENABLE_WHATSAPP_VOICE = "true";
    process.env.GEMINI_API_KEY = "real-test-key";
    process.env.GEMINI_PRIMARY_MODEL = "gemini-configured-test";

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { "content-type": "audio/ogg", "content-length": "3" },
      }),
    );
    generateContentMock.mockResolvedValueOnce({ text: "Is this waterproof?" });

    const res = await transcribeWhatsAppAudio("https://media.example/1", "tok");
    expect(res).toEqual({ ok: true, text: "Is this waterproof?" });
    expect(generateContentMock).toHaveBeenCalledWith(
      expect.objectContaining({ model: "gemini-configured-test" }),
    );
  });
});
