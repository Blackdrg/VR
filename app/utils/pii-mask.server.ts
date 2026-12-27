const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

// Matches international (+...) phones, formatted (XXX-XXX-XXXX / (XXX) XXX-XXXX) phones,
// and 10-digit Indian mobile numbers ([6-9]XXXXXXXXX), while preserving prices ($29.99, ₹1,299),
// order numbers (#1042, ORD-104299), 12/13-digit barcodes (8901234567890), and product codes (SKU-12345).
const PHONE_REGEX =
  /(?<![\w$€£₹¥.#])(?:\+\d[\d\s().-]{6,18}\d|\(\d{3}\)\s*\d{3}[-.\s]?\d{4}|\d{3}[-.\s]\d{3}[-.\s]\d{4}|[6-9]\d{9})(?![\w.])/g;

/**
 * Masks email addresses and phone numbers in free-text fields
 * without altering prices or product codes.
 */
export function maskPii(text: string): string {
  if (!text) return text;
  return text
    .replace(EMAIL_REGEX, "[REDACTED_EMAIL]")
    .replace(PHONE_REGEX, "[REDACTED_PHONE]");
}
