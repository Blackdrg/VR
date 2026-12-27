import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ALLOWED_EXTERNAL_HOSTS = [
  "api.stripe.com",
  "api.razorpay.com",
  "api.resend.com",
  "judge.me",
  "generativelanguage.googleapis.com",
  "api.openai.com",
  "api.anthropic.com",
  "graph.facebook.com",
  "metadata.google.internal",
  "cloudtasks.googleapis.com",
  "api.bigcommerce.com",
  "oauth2.googleapis.com",
];

describe("Server-side fetch SSRF audit", () => {
  it("flags any new unprotected raw fetch(url) in app/services and app/routes", () => {
    const violations: string[] = [];
    for (const dir of [
      "app/services",
      "app/routes",
      "app/adapters",
      "app/channels",
      "app/utils",
      "scripts",
    ]) {
      const fullDir = path.join(process.cwd(), dir);
      if (!fs.existsSync(fullDir)) continue;
      for (const file of fs.readdirSync(fullDir)) {
        if (!/\.(ts|tsx)$/.test(file) || file.includes("__tests__")) continue;
        const content = fs.readFileSync(path.join(fullDir, file), "utf8");
        const matches = content.matchAll(/\bfetch\(([^)]+)\)/g);
        for (const m of matches) {
          const arg = m[1].trim();
          const isSafeWrapper = file === "pdp-auditor.server.ts";
          const isStaticJudgeMe = file === "knowledge-ingest.server.ts" && arg === "url";
          const isStaticProvider = ALLOWED_EXTERNAL_HOSTS.some((h) => arg.includes(h));
          const isInternalOrEnv =
            arg.startsWith('"/') ||
            arg.startsWith("'/") ||
            arg.includes("redisUrl") ||
            arg.includes("slackUrl") ||
            arg.includes("SLACK_ALERTS_WEBHOOK_URL") ||
            arg.includes("baseUrl") ||
            arg.includes("taskUrl") ||
            arg.includes("endpoint") ||
            arg.includes("BASE_URL") ||
            file === "logger.server.ts";
          if (!isSafeWrapper && !isStaticJudgeMe && !isStaticProvider && !isInternalOrEnv) {
            violations.push(`${dir}/${file}: fetch(${arg.slice(0, 60)})`);
          }
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
