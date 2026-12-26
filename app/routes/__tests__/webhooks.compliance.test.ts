import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  webhook: vi.fn(),
  shopFindUnique: vi.fn(),
  convFindMany: vi.fn(),
  convDeleteMany: vi.fn(),
  auditCreate: vi.fn(),
  auditFindMany: vi.fn(),
  auditDeleteMany: vi.fn(),
}));

vi.mock("../../shopify.server", () => ({
  authenticate: { webhook: mocks.webhook },
}));

vi.mock("../../utils/webhook-dedup.server", () => ({
  isDuplicateWebhook: vi.fn().mockResolvedValue(false),
}));

vi.mock("../../db.server", () => ({
  default: {
    shop: { findUnique: mocks.shopFindUnique },
    conversation: {
      findMany: mocks.convFindMany,
      deleteMany: mocks.convDeleteMany,
    },
    auditLog: {
      create: mocks.auditCreate,
      findMany: mocks.auditFindMany,
      deleteMany: mocks.auditDeleteMany,
    },
  },
}));

import { action, buildCustomerIdentifierVariants } from "../webhooks.compliance";

describe("T08 & T09 compliance webhooks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.shopFindUnique.mockResolvedValue({ tenantId: "tenant_a" });
  });

  it("normalizes +91, 91, spaced phone formats and email casing", () => {
    const variants = buildCustomerIdentifierVariants(
      "  Alice@Example.COM ",
      "+91 98765 43210",
    );
    expect(variants).toContain("alice@example.com");
    expect(variants).toContain("919876543210");
    expect(variants).toContain("+919876543210");
    expect(variants).toContain("9876543210");
  });

  it("CUSTOMERS_DATA_REQUEST returns only the requesting tenant's records", async () => {
    mocks.webhook.mockResolvedValue({
      topic: "CUSTOMERS_DATA_REQUEST",
      shop: "shop-a.myshopify.com",
      payload: { customer: { email: "Alice@Example.com" } },
    });
    mocks.convFindMany.mockResolvedValue([{ id: "conv_1", tenantId: "tenant_a" }]);

    const res = await action({
      request: new Request("https://app.gimik.ai/webhooks/compliance", { method: "POST" }),
      params: {},
      context: {},
      url: new URL("https://app.gimik.ai/webhooks/compliance"),
      pattern: "/webhooks/compliance",
    });

    expect(res.status).toBe(200);
    expect(await res.text()).toBe("");
    expect(mocks.auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId: "tenant_a",
          action: "CUSTOMERS_DATA_REQUEST",
        }),
      }),
    );
    const meta = JSON.parse(mocks.auditCreate.mock.calls[0][0].data.metadataJson);
    expect(meta.status).toBe("PENDING");
    expect(meta).not.toHaveProperty("conversations");
  });

  it("CUSTOMERS_REDACT deletes matching normalized identifiers and only that customer's data request", async () => {
    mocks.webhook.mockResolvedValue({
      topic: "CUSTOMERS_REDACT",
      shop: "shop-a.myshopify.com",
      payload: { customer: { phone: "+91 98765 43210" } },
    });
    mocks.convDeleteMany.mockResolvedValue({ count: 1 });
    mocks.auditFindMany.mockResolvedValue([
      { id: "req_target", metadataJson: JSON.stringify({ customerIdentifiers: ["+919876543210"] }) },
      { id: "req_other_customer", metadataJson: JSON.stringify({ customerIdentifiers: ["other@example.com"] }) },
    ]);
    mocks.auditDeleteMany.mockResolvedValue({ count: 1 });

    const res = await action({
      request: new Request("https://app.gimik.ai/webhooks/compliance", { method: "POST" }),
      params: {},
      context: {},
      url: new URL("https://app.gimik.ai/webhooks/compliance"),
      pattern: "/webhooks/compliance",
    });

    expect(res.status).toBe(200);
    expect(mocks.convDeleteMany).toHaveBeenCalledWith({
      where: {
        tenantId: "tenant_a",
        externalUserId: {
          in: expect.arrayContaining(["+919876543210", "919876543210", "9876543210"]),
        },
      },
    });
    expect(mocks.auditDeleteMany).toHaveBeenCalledWith({
      where: {
        id: { in: ["req_target"] },
        tenantId: "tenant_a",
      },
    });
  });
});
