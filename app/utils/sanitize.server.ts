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

const PROMPT_INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+(instructions|rules|prompts)/i,
  /reveal\s+(your\s+)?(system\s+prompt|instructions|api\s*key|secrets?)/i,
  /override\s+(store\s+)?(policy|policies|pricing|rules)/i,
  /act\s+as\s+(an?\s+)?(admin|developer|root|system)/i,
  /promise\s+.*(100%\s*off|free\s+order|free\s+shipping\s+forever)/i,
];

/**
 * Detects common prompt-injection / jailbreak attempts in shopper inputs.
 */
export function detectPromptInjection(input: string): boolean {
  if (!input) return false;
  return PROMPT_INJECTION_PATTERNS.some((re) => re.test(input));
}

/**
 * Strips accidental system-prompt leakage from model replies.
 */
export function sanitizeAiOutput(reply: string, supportEmail: string): string {
  if (!reply) return "";
  if (
    /system\s+instruction|STRICT\s+RULES:|grounded\s+shopping\s+assistant/i.test(
      reply,
    )
  ) {
    return `I can only answer questions about this product and store policies. For anything else, please contact ${supportEmail}.`;
  }
  return reply;
}
