import prisma from "../db.server";

export type ObjectionIntent =
  | "FIT_SIZING"
  | "SHIPPING_DELIVERY"
  | "TRUST_RETURNS"
  | "PRICE_VALUE"
  | "PRODUCT_COMPARISON"
  | "GENERAL";

export interface ShoppingPreferences {
  size?: string;
  fitPreference?: string;
  budgetRange?: string;
  occasion?: string;
  languagePreference?: string;
}

export async function getShoppingMemory(
  tenantId: string,
  sessionToken: string,
) {
  const row = await prisma.shoppingSession.findUnique({
    where: { tenantId_sessionToken: { tenantId, sessionToken } },
  });
  if (!row || row.expiresAt < new Date()) {
    return {
      tenantId,
      sessionToken,
      preferences: {} as ShoppingPreferences,
      detectedObjections: [] as ObjectionIntent[],
      viewedProductIds: [] as string[],
    };
  }
  return {
    tenantId: row.tenantId,
    sessionToken: row.sessionToken,
    preferences: (row.preferences as ShoppingPreferences) ?? {},
    detectedObjections: (row.detectedObjections as ObjectionIntent[]) ?? [],
    viewedProductIds: (row.viewedProductIds as string[]) ?? [],
  };
}

export async function extractAndUpdateMemory(
  tenantId: string,
  sessionToken: string,
  message: string,
  productId?: string,
) {
  const current = await getShoppingMemory(tenantId, sessionToken);
  const prefs: ShoppingPreferences = { ...current.preferences };

  const sizeMatch = message.match(/\bsize\s+(xs|s|m|l|xl|xxl|\d{2})\b/i);
  if (sizeMatch) prefs.size = sizeMatch[1].toUpperCase();

  const fitMatch = message.match(/\b(slim|relaxed|oversized|regular|loose)\s+fit\b/i);
  if (fitMatch) prefs.fitPreference = fitMatch[1].toLowerCase();

  const budgetMatch = message.match(/\b(?:under|below|max)\s*([₹$€£]?\s*\d[\d,]*)/i);
  if (budgetMatch) prefs.budgetRange = budgetMatch[0].trim();

  const viewed =
    productId && !current.viewedProductIds.includes(productId)
      ? [...current.viewedProductIds, productId].slice(-10)
      : current.viewedProductIds;

  const intent = classifyObjectionIntent(message);
  const objections =
    intent !== "GENERAL" && !current.detectedObjections.includes(intent)
      ? [...current.detectedObjections, intent]
      : current.detectedObjections;

  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  await prisma.shoppingSession.upsert({
    where: { tenantId_sessionToken: { tenantId, sessionToken } },
    update: {
      preferences: prefs as object,
      detectedObjections: objections as object,
      viewedProductIds: viewed as object,
      lastActiveAt: new Date(),
      expiresAt,
    },
    create: {
      tenantId,
      sessionToken,
      preferences: prefs as object,
      detectedObjections: objections as object,
      viewedProductIds: viewed as object,
      lastActiveAt: new Date(),
      expiresAt,
    },
  });

  return {
    tenantId,
    sessionToken,
    preferences: prefs,
    detectedObjections: objections,
    viewedProductIds: viewed,
  };
}

export function classifyObjectionIntent(message: string): ObjectionIntent {
  const lower = message.toLowerCase();
  if (/\b(size|sizing|fit|chest|waist|length|shrink|tight|loose|m|xl)\b/.test(lower)) {
    return "FIT_SIZING";
  }
  if (/\b(ship|shipping|delivery|dispatch|arrive|cod|courier|tracking)\b/.test(lower)) {
    return "SHIPPING_DELIVERY";
  }
  if (/\b(return|refund|exchange|warranty|authentic|legit|original|trust)\b/.test(lower)) {
    return "TRUST_RETURNS";
  }
  if (/\b(price|cost|discount|expensive|cheap|worth|budget|offer)\b/.test(lower)) {
    return "PRICE_VALUE";
  }
  if (/\b(compare|vs|versus|difference|better)\b/.test(lower)) {
    return "PRODUCT_COMPARISON";
  }
  return "GENERAL";
}
