import crypto from "node:crypto";

function deriveKey(secret?: string): Buffer {
  const raw =
    secret ||
    process.env.CREDENTIALS_ENCRYPTION_KEY ||
    process.env.SHOPIFY_API_SECRET ||
    "";
  if (
    !raw ||
    raw === "your_api_secret_here" ||
    raw === "your_encryption_key_here"
  ) {
    throw new Error(
      "Missing or placeholder CREDENTIALS_ENCRYPTION_KEY / SHOPIFY_API_SECRET",
    );
  }
  return crypto.createHash("sha256").update(raw, "utf8").digest();
}

/**
 * Encrypts a JSON credentials object using AES-256-GCM (`iv:tag:ciphertext` base64).
 */
export function encryptCredentials(
  payload: Record<string, unknown>,
  secret?: string,
): string {
  const key = deriveKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(payload), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

/**
 * Decrypts an AES-256-GCM encrypted credentials string.
 */
export function decryptCredentials(
  encoded: string | null | undefined,
  secret?: string,
): Record<string, unknown> | null {
  if (!encoded) return null;
  const parts = encoded.split(":");
  if (parts.length !== 3) return null;

  try {
    const key = deriveKey(secret);
    const iv = Buffer.from(parts[0], "base64");
    const tag = Buffer.from(parts[1], "base64");
    const ciphertext = Buffer.from(parts[2], "base64");

    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    return JSON.parse(decrypted.toString("utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}
