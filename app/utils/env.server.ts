import { logWarn } from "./logger.server";
import { validateStagingOverrides } from "./staging-overrides.server";

const REQUIRED_PROD_ENV_VARS = [
  "DATABASE_URL",
  "SHOPIFY_API_KEY",
  "SHOPIFY_API_SECRET",
  "SHOPIFY_APP_URL",
  "GEMINI_API_KEY",
  "WIDGET_JWT_SECRET",
  "CREDENTIALS_ENCRYPTION_KEY",
] as const;

const RECOMMENDED_PROD_ENV_VARS = [
  "DIRECT_URL",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "RESEND_API_KEY",
  "CRON_SECRET",
] as const;

const PLACEHOLDER_RE = /your_.*_here|username:password|your-app-domain/i;

let validatedOnce = false;

/**
 * Fail-fast startup validation for production deployments.
 * Throws if any required secret is missing or still set to a template placeholder.
 */
export function validateProductionEnv(force = false): {
  missing: string[];
  warnings: string[];
} {
  if (validatedOnce && !force) {
    return { missing: [], warnings: [] };
  }

  const missing: string[] = [];
  for (const key of REQUIRED_PROD_ENV_VARS) {
    const val = process.env[key]?.trim();
    if (!val || PLACEHOLDER_RE.test(val)) {
      missing.push(key);
    }
  }

  const warnings: string[] = [];
  for (const key of RECOMMENDED_PROD_ENV_VARS) {
    const val = process.env[key]?.trim();
    if (!val || PLACEHOLDER_RE.test(val)) {
      warnings.push(key);
    }
  }

  const allowSkip =
    process.env.SKIP_ENV_VALIDATION === "1" && !process.env.K_SERVICE;
  if (process.env.NODE_ENV === "production" && !allowSkip) {
    if (missing.length > 0) {
      throw new Error(
        `Missing or placeholder required production env vars: ${missing.join(", ")}`,
      );
    }
    if (warnings.length > 0) {
      logWarn("prod_env_recommended_missing", { missing: warnings });
    }
  }

  validateStagingOverrides();

  validatedOnce = true;
  return { missing, warnings };
}
