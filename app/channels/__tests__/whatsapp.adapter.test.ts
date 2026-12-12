import crypto from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  WhatsAppChannelAdapter,
  getMetaGraphApiVersion,
  parseWhatsAppWebhook,
  verifyWhatsAppSignature,
} from "../whatsapp.adapter";

describe("whatsapp.adapter", () => {
  it("verifies valid X-Hub-Signature-256 HMAC", () => {
    const body = JSON.stringify({ object: "whatsapp_business_account" });
    const secret = "wa_test_secret";
    const sig =
      "sha256=" +
      crypto.createHmac("sha256", secret).update(body, "utf8").digest("hex");

    expect(verifyWhatsAppSignature(body, sig, secret)).toBe(true);
    expect(verifyWhatsAppSignature(body, "sha256=deadbeef", secret)).toBe(false);
  });

  it("parses inbound text and native order messages", () => {
    const parsed = parseWhatsAppWebhook({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    from: "919876543210",
                    type: "text",
                    text: { body: "Is size 9 available?" },
                  },
                  {
                    from: "919876543210",
                    type: "order",
                    order: { product_items: [{ product_retailer_id: "sku1" }] },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toEqual({
      channel: "WHATSAPP",
      externalUserId: "919876543210",
      text: "Is size 9 available?",
    });
    expect(parsed[1].text).toContain("1 item(s)");
  });

  describe("META_GRAPH_API_VERSION", () => {
    const origVersion = process.env.META_GRAPH_API_VERSION;

    afterEach(() => {
      if (origVersion === undefined) delete process.env.META_GRAPH_API_VERSION;
      else process.env.META_GRAPH_API_VERSION = origVersion;
      vi.restoreAllMocks();
    });

    it("defaults to v27.0 and respects META_GRAPH_API_VERSION override", async () => {
      delete process.env.META_GRAPH_API_VERSION;
      expect(getMetaGraphApiVersion()).toBe("v27.0");

      process.env.META_GRAPH_API_VERSION = "v28.0";
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValue(new Response(JSON.stringify({}), { status: 200 }));

      const adapter = new WhatsAppChannelAdapter();
      const res = await adapter.sendReply(
        "919876543210",
        { text: "Hello!" },
        { phoneNumberId: "12345", accessToken: "wa_tok" },
      );

      expect(res.sent).toBe(true);
      expect(fetchSpy).toHaveBeenCalledWith(
        "https://graph.facebook.com/v28.0/12345/messages",
        expect.objectContaining({ method: "POST" }),
      );
    });
  });
});
