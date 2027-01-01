const LOCAL_API_BASE_KEYS = [
  "GEMINI_API_BASE_URL",
  "STRIPE_API_BASE_URL",
  "RAZORPAY_API_BASE_URL",
  "WHATSAPP_API_BASE_URL",
  "SHOPIFY_API_BASE_URL",
] as const;

export type LocalApiBaseKey = (typeof LOCAL_API_BASE_KEYS)[number];

export function isLocalAppUrl(rawUrl: string | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const { hostname } = new URL(rawUrl);
    const host = hostname.toLowerCase();
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "[::1]" ||
      host.endsWith(".local") ||
      host.endsWith(".localhost") ||
      host.endsWith(".internal")
    );
  } catch {
    return false;
  }
}

export function validateStagingOverrides(): void {
  const allowOverrides = process.env.ALLOW_LOCAL_STAGING_OVERRIDES === "true";
  const hasApiOverride = LOCAL_API_BASE_KEYS.some((k) =>
    Boolean(process.env[k]?.trim()),
  );
  const hasLocalMerchantHosts = Boolean(
    process.env.ALLOW_LOCAL_MERCHANT_HOSTS?.trim(),
  );
  const hasSmtpTransport =
    (process.env.EMAIL_TRANSPORT || "").toLowerCase() === "smtp";

  const anyOverrideActive =
    allowOverrides ||
    hasApiOverride ||
    hasLocalMerchantHosts ||
    hasSmtpTransport;

  if (!anyOverrideActive) return;

  if (!allowOverrides && process.env.NODE_ENV === "production") {
    throw new Error(
      "Local staging overrides are set in production without ALLOW_LOCAL_STAGING_OVERRIDES=true. Refusing to start.",
    );
  }

  const appUrl = process.env.SHOPIFY_APP_URL?.trim();
  if (appUrl && !isLocalAppUrl(appUrl)) {
    throw new Error(
      `Refusing to start: local staging overrides are active but SHOPIFY_APP_URL (${appUrl}) is a public URL.`,
    );
  }
}

export function getServiceBaseUrl(
  envKey: LocalApiBaseKey,
  defaultUrl: string,
): string {
  const override = process.env[envKey]?.trim();
  if (!override) return defaultUrl;
  if (
    process.env.NODE_ENV === "production" &&
    process.env.ALLOW_LOCAL_STAGING_OVERRIDES !== "true"
  ) {
    return defaultUrl;
  }
  return override.replace(/\/+$/, "");
}
