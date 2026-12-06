import prisma from "../db.server";
import { redactPii } from "../utils/pii-redact.server";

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
  suggestion: string;
}> = [
  {
    theme: "sizing_fit",
    pattern: /\b(size|sizing|fit|fits|tall|height|weight|width|length|xl|small|medium|large)\b/i,
    suggestion:
      "Add a clear size & fit chart (with height/weight or exact cm/inch measurements) to the product description.",
  },
  {
    theme: "shipping_delivery",
    pattern: /\b(ship|shipping|deliver|delivery|dispatch|days|arrive|express|cod|cash on delivery)\b/i,
    suggestion:
      "State estimated dispatch & delivery timelines (and COD availability if applicable) prominently above the fold.",
  },
  {
    theme: "returns_warranty",
    pattern: /\b(return|refund|exchange|warranty|guarantee|replace|broken)\b/i,
    suggestion:
      "Summarize your return window, exchange process, and warranty coverage in a 2-bullet trust block.",
  },
  {
    theme: "compatibility_specs",
    pattern: /\b(compatible|voltage|220v|110v|usb|bluetooth|ios|android|watt|battery|dimension)\b/i,
    suggestion:
      "Add a structured Technical Specs & Compatibility list (ports, voltage, supported devices, dimensions).",
  },
  {
    theme: "durability_care",
    pattern: /\b(waterproof|wash|washable|fabric|material|leather|cotton|care|clean)\b/i,
    suggestion:
      "Clarify exact material composition, water-resistance rating, and care/washing instructions.",
  },
];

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
    const { theme, suggestion } = classifyObjectionTheme(clean);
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
