import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { maskPii } from "../pii-mask.server";

function collectSourceFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__tests__" || entry.name === "node_modules") continue;
      files.push(...collectSourceFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

describe("maskPii", () => {
  it("masks international and Indian phone formats and emails inside sentences", () => {
    const input =
      "Hi, please email alice.smith+vip@example.co.uk or call +91 98765 43210, +919876543210, 9876543210, +44 20 7946 0958, or (415) 555-1234 today.";
    const out = maskPii(input);
    expect(out).not.toContain("alice.smith+vip@example.co.uk");
    expect(out).not.toContain("98765 43210");
    expect(out).not.toContain("9876543210");
    expect(out).not.toContain("7946 0958");
    expect(out).not.toContain("555-1234");
    expect(out).toContain("[REDACTED_EMAIL]");
    expect(out).toContain("[REDACTED_PHONE]");
  });

  it("preserves prices, order numbers, barcodes, and product codes", () => {
    const input =
      "Order #1042 (ORD-104299) for SKU-12345 / PROD-9876 / A123-456 with barcode 8901234567890 or 012345678901 costs $29.99, ₹1,299.00, or €50.";
    expect(maskPii(input)).toBe(input);
  });

  it("masks card numbers while preserving barcodes", () => {
    expect(maskPii("Pay with 4111 1111 1111 1111 or 4111-1111-1111-1111")).toBe(
      "Pay with [REDACTED_CARD] or [REDACTED_CARD]",
    );
  });

  it("enforces shared write points for QuestionLog and FaqCache across app/ and scripts/", () => {
    const appDir = path.resolve(process.cwd(), "app");
    const scriptsDir = path.resolve(process.cwd(), "scripts");
    const files = [...collectSourceFiles(appDir), ...collectSourceFiles(scriptsDir)];
    const allowedQuestionLog = new Set([
      path.resolve(appDir, "utils", "question-log.server.ts"),
      path.resolve(scriptsDir, "mask-existing-pii.ts"),
    ]);
    const allowedFaqCache = new Set([
      path.resolve(appDir, "services", "cache.server.ts"),
      path.resolve(scriptsDir, "mask-existing-pii.ts"),
      path.resolve(scriptsDir, "redact-faq-cache-pii.ts"),
    ]);

    const violations: string[] = [];
    const writeRe =
      /prisma\.(questionLog|faqCache)\.(create|createMany|update|updateMany|upsert)\b/g;
    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      for (const match of content.matchAll(writeRe)) {
        const model = match[1];
        const allowed = model === "questionLog" ? allowedQuestionLog : allowedFaqCache;
        if (allowed.has(file)) continue;
        const snippet = content.slice(match.index ?? 0, (match.index ?? 0) + 300);
        if (/(questionText|answerText|originalQuestion)\s*:/.test(snippet)) {
          violations.push(
            `${path.relative(process.cwd(), file)}: direct prisma.${model}.${match[2]} with text fields`,
          );
        }
      }
    }
    expect(violations).toEqual([]);
  });
});

describe("cron.retention-purge QuestionLog purge", () => {
  it("deletes only old QuestionLog rows for the right store without modifying usage counts", async () => {
    vi.resetModules();
    const deleteQ = vi.fn().mockResolvedValue({ count: 3 });
    const deleteMsg = vi.fn().mockResolvedValue({ count: 0 });
    const deleteAtc = vi.fn().mockResolvedValue({ count: 0 });
    const deleteCache = vi.fn().mockResolvedValue({ count: 0 });
    const shopUpdate = vi.fn();
    const tenantUpdate = vi.fn();

    vi.doMock("../../db.server", () => ({
      default: {
        tenant: {
          findMany: vi.fn().mockResolvedValue([
            { id: "tenant_1", retentionDays: 30, shop: { id: "shop_1" } },
          ]),
          update: tenantUpdate,
        },
        shop: { update: shopUpdate },
        questionLog: { deleteMany: deleteQ },
        conversationMessage: { deleteMany: deleteMsg },
        atcEvent: { deleteMany: deleteAtc },
        faqCache: { deleteMany: deleteCache },
        authSession: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
        magicLinkToken: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
        deadLetterJob: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      },
    }));

    process.env.CRON_SECRET = "test-cron-secret";
    const { action } = await import("../../routes/cron.retention-purge");
    const res = await action({
      request: new Request("https://app.gimik.ai/cron/retention-purge", {
        method: "POST",
        headers: { Authorization: "Bearer test-cron-secret" },
      }),
      params: {},
      context: {},
      url: new URL("https://app.gimik.ai/cron/retention-purge"),
      pattern: "/cron/retention-purge",
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.purgedQuestionLogs).toBe(3);
    expect(deleteQ).toHaveBeenCalledWith({
      where: {
        shopId: "shop_1",
        createdAt: { lt: expect.any(Date) },
      },
    });
    expect(shopUpdate).not.toHaveBeenCalled();
    expect(tenantUpdate).not.toHaveBeenCalled();
  });
});
