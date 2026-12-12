import prisma from "../db.server";
import { redactPii } from "../utils/pii-redact.server";
import { generateEmbedding } from "./embeddings.server";

export type ObjectionTheme =
  | "sizing_fit"
  | "shipping_delivery"
  | "returns_warranty"
  | "compatibility_specs"
  | "durability_care"
  | "general";

export interface ObjectionCluster {
  theme: ObjectionTheme;
  questionCount: number;
  fallbackCount: number;
  negativeVoteCount: number;
  sampleQuestions: string[];
  pdpPatchSuggestion: string;
}

const THEME_RULES: Array<{
  theme: ObjectionTheme;
  pattern: RegExp;
  prototype: string;
  suggestion: string;
}> = [
  {
    theme: "sizing_fit",
    pattern:
      /\b(size|sizing|fit|fits|tall|height|weight|width|length|xl|small|medium|large|talla|taille|größe|groesse|passform|maße|tamanho|maat)\b|(?:サイズ|フィット|身長|体重|寸法|尺码|大小|साइज|फिट|नाप|माप|مقاس|قياس)/i,
    prototype: "sizing fit measurements height weight dimensions small medium large",
    suggestion:
      "Add a clear size & fit chart (with height/weight or exact cm/inch measurements) to the product description.",
  },
  {
    theme: "shipping_delivery",
    pattern:
      /\b(ship|shipping|deliver|delivery|dispatch|days|arrive|express|cod|cash on delivery|envío|envio|entrega|livraison|délai|versand|lieferung|frete|verzending)\b|(?:配送|送料|届く|お届け|発送|快递|发货|शिपिंग|डिलीवरी|कब तक|شحن|توصيل)/i,
    prototype: "shipping delivery dispatch days arrive express tracking",
    suggestion:
      "State estimated dispatch & delivery timelines (and COD availability if applicable) prominently above the fold.",
  },
  {
    theme: "returns_warranty",
    pattern:
      /\b(return|refund|exchange|warranty|guarantee|replace|broken|devolución|reembolso|garantía|retour|remboursement|garantie|rückgabe|erstattung|troca|ruilen)\b|(?:返品|返金|交換|保証|退货|退款|रिटर्न|रिफंड|वारंटी|واपसी|إرجاع|استرداد|ضمان)/i,
    prototype: "return policy refund exchange warranty guarantee damaged broken",
    suggestion:
      "Summarize your return window, exchange process, and warranty coverage in a 2-bullet trust block.",
  },
  {
    theme: "compatibility_specs",
    pattern:
      /\b(compatible|voltage|220v|110v|usb|bluetooth|ios|android|watt|battery|dimension|compatibilidad|voltaje|batería|compatibilité|kompatibel|spannung|akku)\b|(?:互換|対応|電圧|バッテリー|仕様|兼容|电池|वोल्टेज|बैटरी|कम्पैटिबल|متوافق|بطارية|جهد)/i,
    prototype: "compatibility voltage specs usb bluetooth ios android battery power",
    suggestion:
      "Add a structured Technical Specs & Compatibility list (ports, voltage, supported devices, dimensions).",
  },
  {
    theme: "durability_care",
    pattern:
      /\b(waterproof|wash|washable|fabric|material|leather|cotton|care|clean|impermeable|lavable|algodón|imperméable|lavage|wasserdicht|waschen|baumwolle|leder)\b|(?:防水|洗濯|素材|綿|革|お手入れ|防水|洗|材质|वाटरप्रूफ|धो|कपड़ा|कॉटन|ضد الماء|غسيل|قماش)/i,
    prototype: "waterproof washable material fabric cotton leather care cleaning instructions",
    suggestion:
      "Clarify exact material composition, water-resistance rating, and care/washing instructions.",
  },
];

let cachedThemeEmbeddings: Map<ObjectionTheme, number[]> | null = null;

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

async function classifyWithEmbeddings(
  question: string,
): Promise<{ theme: ObjectionTheme; suggestion: string } | null> {
  const qVec = await generateEmbedding(question);
  if (!qVec) return null;

  if (!cachedThemeEmbeddings) {
    const map = new Map<ObjectionTheme, number[]>();
    for (const rule of THEME_RULES) {
      const vec = await generateEmbedding(rule.prototype);
      if (vec) map.set(rule.theme, vec);
    }
    cachedThemeEmbeddings = map;
  }

  let bestRule: (typeof THEME_RULES)[number] | null = null;
  let bestScore = 0.55;
  for (const rule of THEME_RULES) {
    const vec = cachedThemeEmbeddings.get(rule.theme);
    if (!vec) continue;
    const score = cosineSimilarity(qVec, vec);
    if (score > bestScore) {
      bestScore = score;
      bestRule = rule;
    }
  }

  return bestRule
    ? { theme: bestRule.theme, suggestion: bestRule.suggestion }
    : null;
}

export function classifyObjectionTheme(question: string): {
  theme: ObjectionTheme;
  suggestion: string;
} {
  for (const rule of THEME_RULES) {
    if (rule.pattern.test(question)) {
      return { theme: rule.theme, suggestion: rule.suggestion };
    }
  }
  return {
    theme: "general",
    suggestion:
      "Review top unanswered shopper questions in Q&A Manager and pin canonical answers.",
  };
}

/**
 * Clusters anonymised QuestionLog entries from the past 7 days into
 * actionable objection themes and PDP Patch Suggestions.
 */
export async function buildObjectionReport(
  shopId?: string,
  days = 7,
): Promise<{
  analyzedQuestions: number;
  clusters: ObjectionCluster[];
}> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const logs = await prisma.questionLog.findMany({
    where: {
      ...(shopId ? { shopId } : {}),
      createdAt: { gte: since },
    },
    orderBy: { createdAt: "desc" },
    take: 500,
    select: {
      questionText: true,
      wasFallback: true,
      helpfulVote: true,
    },
  });

  const buckets = new Map<
    ObjectionTheme,
    {
      questionCount: number;
      fallbackCount: number;
      negativeVoteCount: number;
      samples: Set<string>;
      suggestion: string;
    }
  >();

  for (const log of logs) {
    const clean = redactPii(log.questionText);
    let classified = classifyObjectionTheme(clean);
    if (classified.theme === "general" && process.env.GEMINI_API_KEY) {
      const semantic = await classifyWithEmbeddings(clean);
      if (semantic) classified = semantic;
    }
    const { theme, suggestion } = classified;
    const bucket = buckets.get(theme) ?? {
      questionCount: 0,
      fallbackCount: 0,
      negativeVoteCount: 0,
      samples: new Set<string>(),
      suggestion,
    };

    bucket.questionCount += 1;
    if (log.wasFallback) bucket.fallbackCount += 1;
    if (log.helpfulVote === -1) bucket.negativeVoteCount += 1;
    if (bucket.samples.size < 3) bucket.samples.add(clean);
    buckets.set(theme, bucket);
  }

  const clusters: ObjectionCluster[] = Array.from(buckets.entries())
    .map(([theme, b]) => ({
      theme,
      questionCount: b.questionCount,
      fallbackCount: b.fallbackCount,
      negativeVoteCount: b.negativeVoteCount,
      sampleQuestions: Array.from(b.samples),
      pdpPatchSuggestion: b.suggestion,
    }))
    .sort((a, b) => b.fallbackCount - a.fallbackCount || b.questionCount - a.questionCount);

  return {
    analyzedQuestions: logs.length,
    clusters,
  };
}
