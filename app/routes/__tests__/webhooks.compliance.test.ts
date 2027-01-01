import { describe, expect, it, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  webhookAuth: vi.fn(),
  shopFindUnique: vi.fn(),
  auditCreate: vi.fn(),
  sendEmail: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../shopify.server", () => ({
  authenticate: { webhook: mocks.webhookAuth },
}));

vi.mock("../../db.server", () => ({
  default: {
    shop: { findUnique: mocks.shopFindUnique },
    auditLog: { create: mocks.auditCreate },
  },
}));

vi.mock("../../services/email.server", () => ({
  sendEmail: mocks.sendEmail,
}));

vi.mock("../../utils/webhook-dedup.server", () => ({
  withWebhookClaim: async (_req: Request, _topic: string, _shop: string, fn: () => Promise<Response>) => fn(),
}));

import { action } from "../webhooks.compliance";

describe("webhooks.compliance CUSTOMERS_DATA_REQUEST", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.shopFindUnique.mockResolvedValue({
      tenantId: "tenant_1",
      supportEmail: "owner@store.test",
    });
  });

  it("emails the owner with 30-day deadline and no customer data", async () => {
    mocks.webhookAuth.mockResolvedValue({
      shop: "store.myshopify.com",
      topic: "CUSTOMERS_DATA_REQUEST",
      payload: {
        customer: { email: "secret.customer@example.com", phone: "+15551234567" },
      },
    });
    const res = await action({
      request: new Request("https://app.test/webhooks/compliance", { method: "POST" }),
      params: {},
      context: {},
    } as never);
    expect(res.status).toBe(200);
    expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
    const emailArg = mocks.sendEmail.mock.calls[0][0];
    expect(emailArg.to).toEqual(["owner@store.test"]);
    expect(emailArg.subject).toContain("30-day deadline");
    expect(emailArg.text).not.toContain("secret.customer@example.com");
    expect(emailArg.text).not.toContain("+15551234567");
  });
});
