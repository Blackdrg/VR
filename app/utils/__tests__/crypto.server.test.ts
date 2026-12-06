import { describe, expect, it } from "vitest";
import { decryptCredentials, encryptCredentials } from "../crypto.server";

describe("crypto.server", () => {
  const secret = "test_encryption_secret_32_bytes_long";

  it("encrypts and decrypts credentials round-trip with AES-256-GCM", () => {
    const original = { consumerKey: "ck_123", consumerSecret: "cs_456" };
    const encoded = encryptCredentials(original, secret);
    expect(encoded.split(":")).toHaveLength(3);
    expect(decryptCredentials(encoded, secret)).toEqual(original);
  });

  it("returns null when decrypting with wrong secret or tampered data", () => {
    const encoded = encryptCredentials({ token: "abc" }, secret);
    expect(decryptCredentials(encoded, "wrong_secret")).toBeNull();
    expect(decryptCredentials("invalid", secret)).toBeNull();
  });
});
