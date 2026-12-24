import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = {
  authenticateWidgetRequest: vi.fn(),
  checkRateLimitAsync: vi.fn(),
};

vi.mock("../../db.server", () => ({
  default: {
    tenant: {
      findUnique: vi.fn().mockResolvedValue({
        id: "t_pro",
        planTier: "PRO",
        shop: { id: "s_1" },
      }),
    },
  },
}));

vi.mock("../../utils/sdk-auth.server", () => ({
  authenticateWidgetRequest: mocks.authenticateWidgetRequest,
  authenticateSdkTenant: mocks.authenticateWidgetRequest,
  buildCorsHeaders: vi.fn(() => ({})),
  buildSdkCorsHeaders: vi.fn(() => ({})),
  resolveWidgetOrigin: vi.fn(() => "*"),
}));

vi.mock("../../services/ratelimit.server", () => ({
  checkRateLimitAsync: mocks.checkRateLimitAsync,
}));

vi.mock("../../utils/proxy-hmac.server", () => ({
  getClientIp: vi.fn(() => "127.0.0.1"),
}));

describe("Shopper-facing routes and widgets never leak billing/plan/credit messages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.checkRateLimitAsync.mockResolvedValue({ allowed: true });
  });

  it("api.v1.agent.chat returns neutral message without billing/plan/price wording on non-GROWTH plan", async () => {
    mocks.authenticateWidgetRequest.mockResolvedValue({
      ok: true,
      tenantId: "t_pro",
      tenant: { id: "t_pro", planTier: "PRO", shop: { id: "s_1" } },
    });

    const { action } = await import("../api.v1.agent.chat");
    const req = new Request("http://localhost:3000/api/v1/agent/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productId: "1", message: "Does it fit?" }),
    });

    const res = await action({ request: req, params: {}, context: {} } as never);
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toBe("Answers are unavailable right now.");
    expect(body.error).not.toMatch(/upgrade|growth|\$49|plan|billing|credit/i);
  });

  it("both gimik-sdk.js and faq-widget.js define neutral unavailable copy in all 6 locales", () => {
    for (const relPath of [
      "public/sdk/gimik-sdk.js",
      "extensions/faq-widget/assets/faq-widget.js",
    ]) {
      const content = fs.readFileSync(path.resolve(relPath), "utf8");
      for (const locale of ["en:", "fr:", "de:", "es:", "hi:", "ar:"]) {
        expect(content).toContain(locale);
      }
      expect(content).toContain("Answers are unavailable right now.");
      expect(content).toContain("fallbackEmail");
    }
  });
});
