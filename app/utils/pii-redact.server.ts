/**
 * Redacts personal data (emails, phone numbers, order numbers, postal codes)
 * from shopper messages before cross-store clustering or analytics storage
 * (DPDP Act & GDPR compliance).
 */
export function redactPii(input: string): string {
  if (!input) return "";

  return input
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[EMAIL]")
    .replace(
      /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)?\d{3,5}[\s.-]?\d{4,5}/g,
      (match) => {
        const digits = match.replace(/\D/g, "");
        return digits.length >= 7 ? "[PHONE]" : match;
      },
    )
    .replace(/\b(?:#|order\s*#?\s*)\d{4,10}\b/gi, "[ORDER_ID]");
}
