/**
 * Strips HTML tags and entities from product descriptions and store policies,
 * collapsing whitespace and truncating to a safe token budget.
 */
export function stripHtml(
  html: string | null | undefined,
  maxLength = 4000,
): string {
  if (!html) return "";

  const withoutScripts = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ");

  const plain = withoutScripts
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (plain.length <= maxLength) return plain;
  return `${plain.slice(0, maxLength - 3).trimEnd()}...`;
}

/**
 * Normalizes a Shopify product ID (numeric or GID) to a canonical Product GID.
 */
export function normalizeProductGid(productId: string | number): string {
  const raw = String(productId).trim();
  if (raw.startsWith("gid://shopify/Product/")) {
    return raw;
  }
  const numeric = raw.replace(/\D/g, "");
  return numeric ? `gid://shopify/Product/${numeric}` : raw;
}
