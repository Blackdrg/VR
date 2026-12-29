import { safeFetch } from "./pdp-auditor.server";
import { getGeminiPrimaryModel } from "./ai.server";

const MAX_WHATSAPP_AUDIO_BYTES = 5 * 1024 * 1024;

/**
 * Downloads a WhatsApp voice note, transcribes it with the configured Gemini
 * primary model, and discards the audio buffer immediately.
 */
export async function transcribeWhatsAppAudio(
  mediaUrl: string,
  accessToken: string,
): Promise<{ ok: true; text: string } | { ok: false; reason: string }> {
  if (process.env.ENABLE_WHATSAPP_VOICE !== "true") {
    return { ok: false, reason: "VOICE_DISABLED" };
  }
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "your_gemini_api_key_here") {
    return { ok: false, reason: "GEMINI_UNAVAILABLE" };
  }
  let audioBuffer: ArrayBuffer | null = null;
  try {
    const res = await safeFetch(mediaUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return { ok: false, reason: "DOWNLOAD_FAILED" };
    const contentLength = Number(res.headers.get("content-length") || 0);
    if (contentLength > MAX_WHATSAPP_AUDIO_BYTES) {
      return { ok: false, reason: "AUDIO_TOO_LARGE" };
    }
    audioBuffer = await res.arrayBuffer();
    if (audioBuffer.byteLength > MAX_WHATSAPP_AUDIO_BYTES) {
      return { ok: false, reason: "AUDIO_TOO_LARGE" };
    }
    const { GoogleGenAI } = await import("@google/genai");
    const ai = new GoogleGenAI({ apiKey });
    const mimeType = res.headers.get("content-type") || "audio/ogg";
    const base64 = Buffer.from(audioBuffer).toString("base64");
    const out = await ai.models.generateContent({
      model: getGeminiPrimaryModel(),
      contents: [
        {
          role: "user",
          parts: [
            {
              text: "Transcribe this shopper voice note accurately. Return only the transcript.",
            },
            { inlineData: { mimeType, data: base64 } },
          ],
        },
      ],
    });
    const text = (out.text ?? "").trim();
    return text ? { ok: true, text } : { ok: false, reason: "EMPTY_TRANSCRIPT" };
  } finally {
    audioBuffer = null;
  }
}
