const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

// Matches international (+...) phones, formatted (XXX-XXX-XXXX / (XXX) XXX-XXXX) phones,
// and 10-digit Indian mobile numbers ([6-9]XXXXXXXXX), while preserving prices ($29.99, ₹1,299),
// order numbers (#1042, ORD-104299), 12/13-digit barcodes (8901234567890), and product codes (SKU-12345).
const PHONE_REGEX =
  /(?<![\w$€£₹¥.#])(?:\+\d[\d\s().-]{6,18}\d|\(\d{3}\)\s*\d{3}[-.\s]?\d{4}|\d{3}[-.\s]\d{3}[-.\s]\d{4}|[6-9]\d{9})(?![\w.])/g;

const CARD_REGEX = /(?<![\w$€£₹¥.#-])(?:\d[ -]?){13,19}(?![\w.-])/g;

function isLuhnValid(digits: string): boolean {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

/**
 * Masks email addresses, card numbers, and phone numbers in free-text fields
 * without altering prices, order numbers, or product codes.
 */
export function maskPii(text: string): string {
  if (!text) return text;
  return text
    .replace(EMAIL_REGEX, "[REDACTED_EMAIL]")
    .replace(CARD_REGEX, (match) => {
      const digits = match.replace(/\D/g, "");
      if (digits.length >= 13 && digits.length <= 19 && /^[3456]/.test(digits) && isLuhnValid(digits)) {
        return "[REDACTED_CARD]";
      }
      return match;
    })
    .replace(PHONE_REGEX, "[REDACTED_PHONE]");
}
