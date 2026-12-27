import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";

const PINNED_MAX_BYTES = 1_048_576;
const PINNED_DEFAULT_TIMEOUT_MS = 5_000;

export async function fetchWithPinnedDns(
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  const parsed = new URL(url);
  const [pinnedIp] = await resolvePublicAddresses(parsed.hostname);
  const family = net.isIPv6(pinnedIp) ? 6 : 4;
  const mod = parsed.protocol === "https:" ? https : http;
  const headers = Object.fromEntries(new Headers(init.headers));
  headers["accept-encoding"] = "identity";
  const body = typeof init.body === "string" ? init.body : null;
  if (body !== null) headers["content-length"] = String(Buffer.byteLength(body));

  return new Promise<Response>((resolve, reject) => {
    const req = mod.request(
      parsed,
      {
        method: init.method || "GET",
        headers,
        signal: init.signal ?? AbortSignal.timeout(PINNED_DEFAULT_TIMEOUT_MS),
        // Node asks for a list when address-family auto selection is on
        lookup: (_host, options, cb) => {
          if (options.all) cb(null, [{ address: pinnedIp, family }]);
          else cb(null, pinnedIp, family);
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          try {
            const out = new Headers();
            for (const [k, v] of Object.entries(res.headers)) {
              for (const item of [v ?? []].flat()) out.append(k, item);
            }
            const status = res.statusCode ?? 502;
            const bodyless = [101, 103, 204, 205, 304].includes(status);
            resolve(
              new Response(bodyless ? null : Buffer.concat(chunks), {
                status,
                headers: out,
              }),
            );
          } catch (err) {
            reject(err);
          }
        };
        res.on("data", (chunk: Buffer) => {
          if (settled) return;
          chunks.push(chunk.subarray(0, PINNED_MAX_BYTES - size));
          size += chunk.length;
          if (size >= PINNED_MAX_BYTES) {
            finish();
            res.destroy();
          }
        });
        res.on("end", finish);
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    if (body !== null) req.write(body);
    req.end();
  });
}

import { GoogleGenAI } from "@google/genai";
import {
  generateGroundedAnswer,
  getGeminiFallbackModel,
  getGeminiPrimaryModel,
} from "./ai.server";
import { logError } from "../utils/logger.server";

export interface ExtractedProductPage {
  url: string;
  title: string;
  price: string | null;
  currency: string | null;
  imageUrl: string | null;
  description: string;
  rawText: string;
  platformHint: "Shopify" | "WooCommerce" | "E-commerce";
}

export interface MissingBuyingDoubt {
  id: string;
  category: string;
  doubt: string;
  whyItHurts: string;
  suggestedAnswer: string;
}

export interface PdpAuditReport {
  product: ExtractedProductPage;
  overallScore: number;
  summary: string;
  missingDoubts: MissingBuyingDoubt[];
  generatedBy: "gemini" | "heuristic";
  auditedAt: string;
}

const PRIVATE_IP_PATTERNS = [
  /^0\./,
  /^10\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^127\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^192\.168\./,
  /^22[4-9]\./,
  /^23\d\./,
  /^24\d\./,
  /^25\d\./,
  /^::$/,
  /^::1$/i,
  /^f[cd][0-9a-f]{2}:/i,
  /^fe[89ab][0-9a-f]:/i,
  /^ff[0-9a-f]{2}:/i,
];

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const normalized = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!normalized) return true;
  if (normalized.startsWith("::ffff:")) {
    const mapped = normalized.slice(7);
    // Node URL normalizes ::ffff:127.0.0.1 to ::ffff:7f00:1
    const hexMatch = mapped.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const dotted = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return PRIVATE_IP_PATTERNS.some((re) => re.test(dotted));
    }
    return PRIVATE_IP_PATTERNS.some((re) => re.test(mapped));
  }
  return PRIVATE_IP_PATTERNS.some((re) => re.test(normalized));
}

/**
 * Resolves DNS A/AAAA records for a hostname and rejects any private/reserved IPs
 * (prevents DNS rebinding / nip.io SSRF).
 */
export async function assertPublicDns(hostname: string): Promise<void> {
  await resolvePublicAddresses(hostname);
}

async function resolvePublicAddresses(hostname: string): Promise<string[]> {
  const cleanHost = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (net.isIP(cleanHost)) {
    if (isPrivateOrReservedIp(cleanHost)) {
      throw new Error("Private or local network URLs cannot be audited.");
    }
    return [cleanHost];
  }

  let records: Array<{ address: string }>;
  try {
    records = await dns.promises.lookup(cleanHost, { all: true });
  } catch {
    throw new Error("Could not resolve product page hostname.");
  }
  if (!records || records.length === 0) {
    throw new Error("Could not resolve product page hostname.");
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error("Private or local network URLs cannot be audited.");
    }
  }
  return records.map((rec) => rec.address);
}

/**
 * Validates that a user-submitted URL is a public HTTP(S) URL and blocks
 * localhost / private network targets to prevent SSRF.
 */
export function validatePublicProductUrl(
  rawUrl: string,
): { ok: true; url: URL } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: "Please enter a product URL." };
  }
  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { ok: false, error: "Please enter a valid product URL." };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, error: "Only HTTP and HTTPS URLs are supported." };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    isPrivateOrReservedIp(host)
  ) {
    return {
      ok: false,
      error: "Private or local network URLs cannot be audited.",
    };
  }

  return { ok: true, url: parsed };
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function stripHtmlToText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  );
}

function extractMetaContent(html: string, key: string): string | null {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(
      `<meta[^>]+(?:name|property)=["']${escaped}["'][^>]+content=["']([^"']+)["']`,
      "i",
    ),
    new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["']${escaped}["']`,
      "i",
    ),
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1]) return decodeHtmlEntities(match[1].trim());
  }
  return null;
}

function extractProductJsonLd(html: string): {
  title?: string;
  description?: string;
  price?: string;
  currency?: string;
  image?: string;
} {
  const blocks = html.match(
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  );
  if (!blocks) return {};

  for (const block of blocks) {
    const inner = block
      .replace(/^<script[^>]*>/i, "")
      .replace(/<\/script>$/i, "")
      .trim();
    try {
      const parsed = JSON.parse(inner) as Record<string, unknown> | Array<Record<string, unknown>>;
      const items = Array.isArray(parsed)
        ? parsed
        : Array.isArray((parsed as { "@graph"?: unknown[] })["@graph"])
          ? ((parsed as { "@graph": Record<string, unknown>[] })["@graph"])
          : [parsed];
      for (const item of items) {
        if (!item || typeof item !== "object") continue;
        const typeVal = String(item["@type"] ?? "").toLowerCase();
        if (typeVal.includes("product")) {
          const offers = item.offers as
            | Record<string, unknown>
            | Array<Record<string, unknown>>
            | undefined;
          const firstOffer = Array.isArray(offers) ? offers[0] : offers;
          const rawImage = Array.isArray(item.image) ? item.image[0] : item.image;
          return {
            title: typeof item.name === "string" ? item.name.trim() : undefined,
            description:
              typeof item.description === "string"
                ? stripHtmlToText(item.description)
                : undefined,
            price:
              firstOffer?.price !== undefined
                ? String(firstOffer.price)
                : undefined,
            currency:
              typeof firstOffer?.priceCurrency === "string"
                ? firstOffer.priceCurrency
                : undefined,
            image: typeof rawImage === "string" ? rawImage : undefined,
          };
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }
  return {};
}

const MAX_RESPONSE_BYTES = 512 * 1024; // 512 KB cap per fetched PDP
const FETCH_TIMEOUT_MS = 7000;

async function readResponseWithByteCap(
  res: Response,
  maxBytes = MAX_RESPONSE_BYTES,
): Promise<string> {
  const contentLength = Number(res.headers.get("content-length") || 0);
  if (contentLength > maxBytes) {
    throw new Error("Product page is too large to audit (exceeds 512 KB limit).");
  }
  if (!res.body) {
    return (await res.text()).slice(0, maxBytes);
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let streamDone = false;
  while (!streamDone) {
    const { done, value } = await reader.read();
    if (done) {
      streamDone = true;
      break;
    }
    if (value) {
      const remaining = maxBytes - total;
      if (remaining <= 0) {
        await reader.cancel().catch(() => {});
        streamDone = true;
        break;
      }
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        await reader.cancel().catch(() => {});
        streamDone = true;
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(merged);
}

const MAX_REDIRECTS = 3;

export async function safeFetchPublicUrl(
  initialUrl: URL,
  headers: Record<string, string> = {},
  timeoutMs = 10_000,
  options: { httpsOnly?: boolean; method?: string; body?: string } = {},
): Promise<Response> {
  if (options.httpsOnly && initialUrl.protocol !== "https:") {
    throw new Error("Only https:// URLs are allowed.");
  }
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (options.httpsOnly && currentUrl.protocol !== "https:") {
      throw new Error("Only https:// URLs are allowed.");
    }
    const res = await fetchWithPinnedDns(currentUrl.toString(), {
      method: options.method || "GET",
      redirect: "manual",
      headers,
      ...(options.body !== undefined ? { body: options.body } : {}),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) {
        throw new Error("Redirect response missing Location header.");
      }
      if (hop === MAX_REDIRECTS) {
        throw new Error("Too many redirects while fetching product page.");
      }
      const nextRaw = new URL(location, currentUrl).toString();
      const validated = validatePublicProductUrl(nextRaw);
      if (!validated.ok) {
        throw new Error(validated.error);
      }
      if (options.httpsOnly && validated.url.protocol !== "https:") {
        throw new Error("Only https:// URLs are allowed.");
      }
      currentUrl = validated.url;
      continue;
    }

    return res;
  }
  throw new Error("Too many redirects while fetching product page.");
}

/**
 * Fetches a single public Shopify/WooCommerce product page and extracts
 * structured product copy for auditing.
 */
export async function fetchAndExtractProductPage(
  validatedUrl: URL,
): Promise<ExtractedProductPage> {
  const urlString = validatedUrl.toString();

  // Fast path: if Shopify /products/<handle> URL, also try <url>.json in parallel
  const isShopifyProductPath = /\/products\/[^/?#]+/i.test(
    validatedUrl.pathname,
  );
  const jsonUrl = isShopifyProductPath
    ? new URL(`${validatedUrl.origin}${validatedUrl.pathname.replace(/\/$/, "")}.json`)
    : null;

  const [htmlRes, shopifyJsonRes] = await Promise.all([
    safeFetchPublicUrl(
      validatedUrl,
      {
        "User-Agent":
          "Mozilla/5.0 (compatible; GimikPDPAuditor/1.0; +https://gimik.ai)",
        Accept: "text/html,application/xhtml+xml",
      },
      FETCH_TIMEOUT_MS,
    ),
    jsonUrl
      ? safeFetchPublicUrl(
          jsonUrl,
          { Accept: "application/json" },
          4000,
        ).catch(() => null)
      : Promise.resolve(null),
  ]);

  if (!htmlRes.ok) {
    throw new Error(
      `Could not fetch product page (HTTP ${htmlRes.status}). Make sure the page is public.`,
    );
  }

  const html = await readResponseWithByteCap(htmlRes);
  const ld = extractProductJsonLd(html);

  let shopifyTitle: string | undefined;
  let shopifyBody: string | undefined;
  let shopifyPrice: string | undefined;
  let shopifyImage: string | undefined;
  let detectedShopify = false;

  if (shopifyJsonRes && shopifyJsonRes.ok) {
    try {
      const jsonText = await readResponseWithByteCap(shopifyJsonRes, 256 * 1024);
      const sj = JSON.parse(jsonText) as {
        product?: {
          title?: string;
          body_html?: string;
          variants?: Array<{ price?: string }>;
          image?: { src?: string };
        };
      };
      if (sj.product?.title) {
        detectedShopify = true;
        shopifyTitle = sj.product.title;
        shopifyBody = sj.product.body_html
          ? stripHtmlToText(sj.product.body_html)
          : undefined;
        shopifyPrice = sj.product.variants?.[0]?.price;
        shopifyImage = sj.product.image?.src;
      }
    } catch {
      // Fall back to HTML parsing
    }
  }

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const htmlTitle = titleMatch?.[1]
    ? decodeHtmlEntities(titleMatch[1].trim())
    : "";
  const ogTitle = extractMetaContent(html, "og:title");
  const ogDesc =
    extractMetaContent(html, "og:description") ||
    extractMetaContent(html, "description");
  const ogImage = extractMetaContent(html, "og:image");
  const ogPrice =
    extractMetaContent(html, "product:price:amount") ||
    extractMetaContent(html, "og:price:amount");
  const ogCurrency =
    extractMetaContent(html, "product:price:currency") ||
    extractMetaContent(html, "og:price:currency");

  const platformHint: ExtractedProductPage["platformHint"] =
    detectedShopify ||
    /cdn\.shopify\.com|Shopify\.shop/i.test(html)
      ? "Shopify"
      : /woocommerce|wp-content\/plugins\/woocommerce/i.test(html)
        ? "WooCommerce"
        : "E-commerce";

  const title =
    shopifyTitle || ld.title || ogTitle || htmlTitle || validatedUrl.hostname;
  const description = (
    shopifyBody ||
    ld.description ||
    ogDesc ||
    ""
  ).slice(0, 2000);
  const rawText = stripHtmlToText(html).slice(0, 6000);

  return {
    url: urlString,
    title: title.slice(0, 180),
    price: shopifyPrice || ld.price || ogPrice || null,
    currency: ld.currency || ogCurrency || null,
    imageUrl: shopifyImage || ld.image || ogImage || null,
    description: description || rawText.slice(0, 800),
    rawText,
    platformHint,
  };
}

interface ObjectionCheck {
  id: string;
  category: string;
  keywords: RegExp;
  doubt: (title: string) => string;
  whyItHurts: string;
  suggestedAnswer: string;
}

const HEURISTIC_CHECKS: ObjectionCheck[] = [
  {
    id: "sizing",
    category: "Sizing & Fit",
    keywords: /\b(size|sizing|fit|true to size|dimensions|measurements|cm|inches|length|width)\b/i,
    doubt: (title) => `Does "${title}" run true to size, and what are the exact measurements?`,
    whyItHurts:
      "Unclear sizing or dimensions is the #1 driver of pre-purchase hesitation and costly size-exchange returns.",
    suggestedAnswer:
      "Confirm exact product dimensions or fit guidance (true-to-size vs. relaxed) and highlight the closest size recommendation.",
  },
  {
    id: "care",
    category: "Wash & Care",
    keywords: /\b(wash|care|clean|dry clean|machine wash|dishwasher|wipe|maintenance)\b/i,
    doubt: () => "How should I wash, clean, or care for this without damaging it?",
    whyItHurts:
      "Shoppers abandon carts when they worry a material requires high-maintenance dry cleaning or delicate care.",
    suggestedAnswer:
      "State clear care instructions (e.g., machine wash cold, air dry, or wipe clean) directly on the product page.",
  },
  {
    id: "shipping",
    category: "Shipping & Delivery",
    keywords: /\b(ships in|delivery|dispatch|business days|arrives|estimated delivery|tracking)\b/i,
    doubt: () => "How fast does this ship and when will it arrive?",
    whyItHurts:
      "Gift buyers and deadline shoppers leave if dispatch time and delivery estimates are hidden in a footer policy page.",
    suggestedAnswer:
      "Surface dispatch speed (e.g., ships within 24–48 hours) and estimated delivery window right below Add to Cart.",
  },
  {
    id: "returns",
    category: "Returns & Warranty",
    keywords: /\b(return policy|free returns|money-back|warranty|guarantee|exchange)\b/i,
    doubt: () => "What happens if it doesn't work out—are returns or exchanges easy?",
    whyItHurts:
      "First-time buyers hesitate on higher-AOV items when return windows and exchange rules aren't visible next to the Buy button.",
    suggestedAnswer:
      "Highlight your return/exchange window and any warranty coverage right where shoppers decide to buy.",
  },
  {
    id: "compatibility",
    category: "Materials & Compatibility",
    keywords: /\b(compatible|fits up to|material|cotton|polyester|leather|allergen|hypoallergenic|ingredients)\b/i,
    doubt: (title) => `What exact materials is "${title}" made of, and what is it compatible with?`,
    whyItHurts:
      "Missing material breakdown or compatibility specs causes shoppers to bounce to Amazon or competitors with clearer specs.",
    suggestedAnswer:
      "List exact material composition or device/model compatibility—and let Gimik AI rescue non-matches with an alternative product.",
  },
  {
    id: "whats-included",
    category: "In the Box / Specs",
    keywords: /\b(included|in the box|comes with|weight|capacity|battery|waterproof)\b/i,
    doubt: () => "What exactly is included in the package and are any accessories required?",
    whyItHurts:
      "Ambiguity about what comes in the box leads to pre-purchase support tickets and negative reviews.",
    suggestedAnswer:
      "Specify every included item and whether any add-on or accessory is sold separately.",
  },
];

export function buildHeuristicAudit(
  product: ExtractedProductPage,
): PdpAuditReport {
  const haystack = `${product.title}\n${product.description}\n${product.rawText}`;
  const missing: MissingBuyingDoubt[] = [];

  for (const check of HEURISTIC_CHECKS) {
    if (!check.keywords.test(haystack)) {
      missing.push({
        id: check.id,
        category: check.category,
        doubt: check.doubt(product.title),
        whyItHurts: check.whyItHurts,
        suggestedAnswer: check.suggestedAnswer,
      });
    }
  }

  // Pad to 5 doubts if the page already covers most keywords
  for (const check of HEURISTIC_CHECKS) {
    if (missing.length >= 5) break;
    if (!missing.some((m) => m.id === check.id)) {
      missing.push({
        id: check.id,
        category: check.category,
        doubt: check.doubt(product.title),
        whyItHurts: check.whyItHurts,
        suggestedAnswer: check.suggestedAnswer,
      });
    }
  }

  const finalFive = missing.slice(0, 5);
  const coveredCount = HEURISTIC_CHECKS.length - finalFive.length;
  const overallScore = Math.max(28, Math.min(88, 38 + coveredCount * 10));

  return {
    product,
    overallScore,
    summary: `We analyzed "${product.title}" (${product.platformHint}) and identified 5 high-impact buying doubts missing or buried on the product page.`,
    missingDoubts: finalFive,
    generatedBy: "heuristic",
    auditedAt: new Date().toISOString(),
  };
}

/**
 * Runs Gemini against the extracted product page to output
 * "5 Buying Doubts Missing From This Product Page".
 */
export async function auditProductPageWithGemini(
  product: ExtractedProductPage,
): Promise<PdpAuditReport> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "your_gemini_api_key_here") {
    return buildHeuristicAudit(product);
  }

  const ai = new GoogleGenAI({ apiKey });
  const primaryModel = getGeminiPrimaryModel();
  const fallbackModel = getGeminiFallbackModel();

  const prompt = [
    `Analyze this e-commerce product page (${product.platformHint}) as a conversion rate optimization expert.`,
    `Identify the top 5 specific pre-purchase buying doubts that are MISSING or under-explained on this page and likely causing Add-to-Cart drop-off or returns.`,
    `Return strict JSON matching this shape:`,
    `{ "overallScore": number (20-95), "summary": string (1-2 sentences), "missingDoubts": [ { "category": string, "doubt": string, "whyItHurts": string, "suggestedAnswer": string } ] }`,
    ``,
    `PRODUCT TITLE: ${product.title}`,
    `PRICE: ${product.price ? `${product.currency ?? ""} ${product.price}`.trim() : "Not listed"}`,
    `DESCRIPTION: ${product.description.slice(0, 1800)}`,
    `PAGE COPY EXCERPT: ${product.rawText.slice(0, 3500)}`,
  ].join("\n");

  try {
    let response;
    try {
      response = await ai.models.generateContent({
        model: primaryModel,
        contents: prompt,
        config: {
          temperature: 0.2,
          maxOutputTokens: 900,
          responseMimeType: "application/json",
        },
      });
    } catch (err) {
      if (fallbackModel && fallbackModel !== primaryModel) {
        response = await ai.models.generateContent({
          model: fallbackModel,
          contents: prompt,
          config: {
            temperature: 0.2,
            maxOutputTokens: 900,
            responseMimeType: "application/json",
          },
        });
      } else {
        throw err;
      }
    }

    const raw = (response.text || "").trim();
    const cleaned = raw.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    const parsed = JSON.parse(cleaned) as {
      overallScore?: number;
      summary?: string;
      missingDoubts?: Array<{
        category?: string;
        doubt?: string;
        whyItHurts?: string;
        suggestedAnswer?: string;
      }>;
    };

    if (
      Array.isArray(parsed.missingDoubts) &&
      parsed.missingDoubts.length >= 3
    ) {
      const doubts: MissingBuyingDoubt[] = parsed.missingDoubts
        .slice(0, 5)
        .map((d, idx) => ({
          id: `doubt-${idx + 1}`,
          category: String(d.category || "Conversion Leak").slice(0, 48),
          doubt: String(d.doubt || "").slice(0, 220),
          whyItHurts: String(d.whyItHurts || "").slice(0, 260),
          suggestedAnswer: String(d.suggestedAnswer || "").slice(0, 320),
        }))
        .filter((d) => d.doubt.length > 0);

      if (doubts.length > 0) {
        return {
          product,
          overallScore: Math.max(
            15,
            Math.min(95, Number(parsed.overallScore) || 54),
          ),
          summary:
            typeof parsed.summary === "string" && parsed.summary.trim()
              ? parsed.summary.trim()
              : `We analyzed "${product.title}" and found ${doubts.length} conversion-blocking doubts.`,
          missingDoubts: doubts,
          generatedBy: "gemini",
          auditedAt: new Date().toISOString(),
        };
      }
    }
  } catch (err) {
    logError("pdp_auditor_gemini_failed", err, { url: product.url });
  }

  return buildHeuristicAudit(product);
}

/**
 * Powers the live interactive Gimik AI preview on /audit for the audited product.
 */
export async function answerAuditPreviewQuestion(
  product: ExtractedProductPage,
  question: string,
): Promise<{ answer: string; wasFallback: boolean; model: string }> {
  const result = await generateGroundedAnswer({
    question,
    productTitle: product.title,
    productDescription: product.description,
    variantsSummary: product.price
      ? `Listed price: ${product.currency ?? ""} ${product.price}`.trim()
      : "",
    storePagesContext: product.rawText.slice(0, 2000),
    supportEmail: "support@store.com",
  });

  if (result.wasFallback) {
    return {
      answer: `This detail isn't currently listed on "${product.title}"—that's a conversion leak! Once connected, Gimik AI pulls this from your store policies, metafields, and Judge.me/Loox reviews automatically.`,
      wasFallback: true,
      model: result.model,
    };
  }

  return {
    answer: result.answer,
    wasFallback: false,
    model: result.model,
  };
}

export async function verifyDomainControl(
  host: string,
  expectedToken: string,
): Promise<boolean> {
  if (process.env.ALLOW_LOCAL_STAGING_OVERRIDES === "true") {
    const allowedHosts = (process.env.ALLOW_LOCAL_MERCHANT_HOSTS || "")
      .split(",")
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean);
    const hostnameOnly = host.split(":")[0]?.toLowerCase() || "";
    if (allowedHosts.includes(hostnameOnly)) {
      try {
        const res = await fetch(`http://${host}/.well-known/gimik-verify.txt`, {
          signal: AbortSignal.timeout(5000),
        });
        if (res.ok) {
          const text = await res.text();
          if (text.includes(expectedToken)) return true;
        }
      } catch {
        // Fall through
      }
    }
  }
  const validated = validatePublicProductUrl(`https://${host}/.well-known/gimik-verify.txt`);
  if (!validated.ok) {
    return false;
  }
  const expectedValue = `gimik-verify=${expectedToken}`;
  try {
    const records = await dns.promises.resolveTxt(`_gimik-verify.${host}`);
    if (records.some((chunks) => chunks.join("").includes(expectedValue))) {
      return true;
    }
  } catch {
    // Fall through to .well-known check
  }
  try {
    const res = await safeFetchPublicUrl(validated.url, {}, 5000, { httpsOnly: true });
    if (res.ok) {
      const text = await res.text();
      if (text.includes(expectedValue)) return true;
    }
  } catch {
    // Verification failed
  }
  return false;
}
