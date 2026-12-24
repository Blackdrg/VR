import fs from "node:fs";
import path from "node:path";

const REQUIRED_PROD_KEYS = [
  "DATABASE_URL",
  "DIRECT_URL",
  "CREDENTIALS_ENCRYPTION_KEY",
  "WIDGET_JWT_SECRET",
  "IP_HASH_SALT",
  "CRON_SECRET",
  "CLOUDFLARE_ORIGIN_SECRET",
  "GEMINI_API_KEY",
  "SHOPIFY_API_SECRET",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "RAZORPAY_KEY_ID",
  "RAZORPAY_KEY_SECRET",
  "RAZORPAY_WEBHOOK_SECRET",
  "RESEND_API_KEY",
  "WHATSAPP_APP_SECRET",
  "WHATSAPP_VERIFY_TOKEN",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "ERROR_WEBHOOK_URL",
];

const PLACEHOLDER_RE = /your_.*_here|username:password|your-app-domain|default-app-home/i;

function parseEnvFile(filePath: string): Record<string, string> {
  const out: Record<string, string> = {};
  const raw = fs.readFileSync(filePath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx < 1) continue;
    const key = trimmed.slice(0, idx).trim();
    let val = trimmed.slice(idx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

const root = process.cwd();
const results: Array<{ check: string; status: "PASS" | "FAIL"; detail: string }> = [];

// 1. .env.production check
const envProdPath = path.join(root, ".env.production");
if (!fs.existsSync(envProdPath)) {
  results.push({
    check: ".env.production",
    status: "FAIL",
    detail: "File not found",
  });
} else {
  const envMap = parseEnvFile(envProdPath);
  const missing = REQUIRED_PROD_KEYS.filter(
    (k) => !envMap[k] || PLACEHOLDER_RE.test(envMap[k]),
  );
  results.push({
    check: ".env.production (20 secrets)",
    status: missing.length === 0 ? "PASS" : "FAIL",
    detail:
      missing.length === 0
        ? "All 20 keys populated"
        : `Missing/placeholder: ${missing.join(", ")}`,
  });
}

// 2. shopify.app.toml placeholder check
const tomlPath = path.join(root, "shopify.app.toml");
const tomlContent = fs.existsSync(tomlPath) ? fs.readFileSync(tomlPath, "utf8") : "";
const hasTomlPlaceholder =
  tomlContent.includes("default-app-home") ||
  tomlContent.includes("your-app-domain.com");
results.push({
  check: "shopify.app.toml URLs",
  status: !hasTomlPlaceholder && tomlContent.length > 0 ? "PASS" : "FAIL",
  detail: hasTomlPlaceholder
    ? "Contains default-app-home or your-app-domain.com"
    : "Live URLs configured",
});

// 3. infra/main.tf env vars check
const tfPath = path.join(root, "infra", "main.tf");
const tfContent = fs.existsSync(tfPath) ? fs.readFileSync(tfPath, "utf8") : "";
const requiredTfVars = [
  "SHOPIFY_APP_URL",
  "CLOUD_TASKS_SERVICE_URL",
  "SHOPIFY_APP_HANDLE",
  "STRIPE_PRICE_PRO",
  "STRIPE_PRICE_GROWTH",
  "RAZORPAY_PLAN_PRO",
  "RAZORPAY_PLAN_GROWTH",
];
const missingTf = requiredTfVars.filter((v) => !tfContent.includes(v));
results.push({
  check: "infra/main.tf Cloud Run env vars",
  status: missingTf.length === 0 ? "PASS" : "FAIL",
  detail:
    missingTf.length === 0
      ? "All required env vars wired"
      : `Missing: ${missingTf.join(", ")}`,
});

console.table(results);
const failed = results.some((r) => r.status === "FAIL");
if (failed) {
  process.exit(1);
}
