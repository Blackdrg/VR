import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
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
});
