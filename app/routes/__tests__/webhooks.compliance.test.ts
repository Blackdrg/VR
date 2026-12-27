import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  webhook: vi.fn(),
  shopFindUnique: vi.fn(),
  convFindMany: vi.fn(),
  convDeleteMany: vi.fn(),
  auditCreate: vi.fn(),
  auditFindMany: vi.fn(),
  auditFindFirst: vi.fn(),
  auditUpdate: vi.fn(),
  auditDeleteMany: vi.fn(),
  tenantFindUnique: vi.fn(),
  questionLogCount: vi.fn(),
  requireDashboardAuth: vi.fn(),
}));

vi.mock("../../shopify.server", () => ({
  authenticate: { webhook: mocks.webhook },
}));

vi.mock("../../utils/webhook-dedup.server", () => ({
  withWebhookClaim: vi.fn((_req: Request, _topic: string, _shop: string, fn: () => Promise<Response>) => fn()),
}));

vi.mock("../../services/auth.server", () => ({
  requireDashboardAuth: mocks.requireDashboardAuth,
  SESSION_COOKIE_NAME: "gimik_session",
}));

vi.mock("../../db.server", () => ({
  default: {
    shop: { findUnique: mocks.shopFindUnique },
    tenant: { findUnique: mocks.tenantFindUnique },
    tenantMember: { findMany: vi.fn().mockResolvedValue([]) },
    questionLog: { count: mocks.questionLogCount },
    conversation: {
      findMany: mocks.convFindMany,
      deleteMany: mocks.convDeleteMany,
    },
    auditLog: {
      create: mocks.auditCreate,
      findMany: mocks.auditFindMany,
      findFirst: mocks.auditFindFirst,
      update: mocks.auditUpdate,
      deleteMany: mocks.auditDeleteMany,
    },
  },
}));

import { action, buildCustomerIdentifierVariants } from "../webhooks.compliance";
import { loader as exportLoader } from "../app.export.$type";
import { loader as appLoader } from "../app";
import { loader as settingsLoader } from "../app.settings";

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

  it("end-to-end: signed webhook -> overdue notice -> list -> refuse non-owner & other store -> download -> FULFILLED", async () => {
    const auditStore: Array<{
      id: string;
      tenantId: string;
      action: string;
      resource: string;
      metadataJson: string;
      createdAt: Date;
    }> = [];

    mocks.auditCreate.mockImplementation(
      async ({ data }: { data: { tenantId: string; action: string; resource: string; metadataJson: string } }) => {
      const record = {
        id: `req_${auditStore.length + 1}`,
        tenantId: data.tenantId,
        action: data.action,
        resource: data.resource,
        metadataJson: data.metadataJson,
        createdAt: new Date(),
      };
      auditStore.push(record);
      return record;
    });
    mocks.auditFindMany.mockImplementation(
      async ({ where }: { where: { tenantId: string; action: string } }) =>
        auditStore.filter((r) => r.tenantId === where.tenantId && r.action === where.action),
    );
    mocks.auditFindFirst.mockImplementation(
      async ({ where }: { where: { id: string; tenantId: string; action: string } }) =>
        auditStore.find(
          (r) => r.id === where.id && r.tenantId === where.tenantId && r.action === where.action,
        ) ?? null,
    );
    mocks.auditUpdate.mockImplementation(
      async ({ where, data }: { where: { id: string }; data: { metadataJson: string } }) => {
      const idx = auditStore.findIndex((r) => r.id === where.id);
      if (idx >= 0) {
        auditStore[idx] = { ...auditStore[idx], metadataJson: data.metadataJson };
      }
      return auditStore[idx];
    });

    // 1. Signed webhook creates PENDING request
    mocks.webhook.mockResolvedValue({
      topic: "CUSTOMERS_DATA_REQUEST",
      shop: "shop-a.myshopify.com",
      payload: { customer: { email: "Alice@Example.com" } },
    });
    mocks.convFindMany.mockResolvedValue([
      {
        id: "conv_1",
        tenantId: "tenant_a",
        externalUserId: "alice@example.com",
        messages: [{ id: "msg_1", content: "Where is my order?" }],
      },
    ]);

    const webhookRes = await action({
      request: new Request("https://app.gimik.ai/webhooks/compliance", { method: "POST" }),
      params: {},
      context: {},
      url: new URL("https://app.gimik.ai/webhooks/compliance"),
      pattern: "/webhooks/compliance",
    });
    expect(webhookRes.status).toBe(200);
    expect(auditStore).toHaveLength(1);

    // Backdate dueAt to simulate overdue request
    const storedMeta = JSON.parse(auditStore[0].metadataJson);
    storedMeta.dueAt = new Date(Date.now() - 86_400_000).toISOString();
    auditStore[0].metadataJson = JSON.stringify(storedMeta);

    // 2. Overdue notice visible on app open for OWNER, hidden for non-owner
    mocks.tenantFindUnique.mockResolvedValue({
      id: "tenant_a",
      name: "Shop A",
      planTier: "PRO",
      monthlyQuestionsUsed: 0,
      monthlyQuestionCap: 1000,
      subscriptionStatus: "ACTIVE",
      graceEndsAt: null,
      shop: { id: "shop_a", shopDomain: "shop-a.myshopify.com", planTier: "PRO", monthlyQuestionsUsed: 0, monthlyQuestionCap: 1000 },
    });
    mocks.questionLogCount.mockResolvedValue(0);
    mocks.requireDashboardAuth.mockResolvedValue({
      tenantId: "tenant_a",
      userId: "user_owner",
      role: "OWNER",
      platform: "STANDALONE",
    });

    const appDataOwner = await appLoader({
      request: new Request("https://app.gimik.ai/app", {
        headers: { Cookie: "gimik_session=valid" },
      }),
      params: {},
      context: {},
      url: new URL("https://app.gimik.ai/app"),
      pattern: "/app",
    });
    expect(appDataOwner.overdueDataRequestCount).toBe(1);

    // 3. List in settings shows PENDING & isOverdue
    const settingsBefore = await settingsLoader({
      request: new Request("https://app.gimik.ai/app/settings", {
        headers: { Cookie: "gimik_session=valid" },
      }),
      params: {},
      context: {},
      url: new URL("https://app.gimik.ai/app/settings"),
      pattern: "/app/settings",
    });
    expect(settingsBefore.dataRequests).toHaveLength(1);
    expect(settingsBefore.dataRequests[0].status).toBe("PENDING");
    expect(settingsBefore.dataRequests[0].isOverdue).toBe(true);

    // 4. Non-owner is refused (403)
    mocks.requireDashboardAuth.mockResolvedValue({
      tenantId: "tenant_a",
      userId: "user_member",
      role: "MEMBER",
      platform: "STANDALONE",
    });
    const nonOwnerRes = await exportLoader({
      request: new Request(`https://app.gimik.ai/app/export/customer-data?requestId=${auditStore[0].id}`),
      params: { type: "customer-data" },
      context: {},
      url: new URL(`https://app.gimik.ai/app/export/customer-data?requestId=${auditStore[0].id}`),
      pattern: "/app/export/:type",
    });
    expect(nonOwnerRes.status).toBe(403);

    // 5. Another store is refused (404)
    mocks.requireDashboardAuth.mockResolvedValue({
      tenantId: "tenant_b",
      userId: "user_other_owner",
      role: "OWNER",
      platform: "STANDALONE",
    });
    const otherStoreRes = await exportLoader({
      request: new Request(`https://app.gimik.ai/app/export/customer-data?requestId=${auditStore[0].id}`),
      params: { type: "customer-data" },
      context: {},
      url: new URL(`https://app.gimik.ai/app/export/customer-data?requestId=${auditStore[0].id}`),
      pattern: "/app/export/:type",
    });
    expect(otherStoreRes.status).toBe(404);

    // 6. Owner downloads and verifies file contents
    mocks.requireDashboardAuth.mockResolvedValue({
      tenantId: "tenant_a",
      userId: "user_owner",
      role: "OWNER",
      platform: "STANDALONE",
    });
    const downloadRes = await exportLoader({
      request: new Request(`https://app.gimik.ai/app/export/customer-data?requestId=${auditStore[0].id}`),
      params: { type: "customer-data" },
      context: {},
      url: new URL(`https://app.gimik.ai/app/export/customer-data?requestId=${auditStore[0].id}`),
      pattern: "/app/export/:type",
    });
    expect(downloadRes.status).toBe(200);
    expect(downloadRes.headers.get("Content-Disposition")).toContain(`customer-data-${auditStore[0].id}.json`);
    const downloadedJson = JSON.parse(await downloadRes.text());
    expect(downloadedJson.requestId).toBe(auditStore[0].id);
    expect(downloadedJson.shop).toBe("shop-a.myshopify.com");
    expect(downloadedJson.conversations).toHaveLength(1);
    expect(downloadedJson.conversations[0].messages[0].content).toBe("Where is my order?");

    // 7. Request now shows FULFILLED and overdue count is 0
    const settingsAfter = await settingsLoader({
      request: new Request("https://app.gimik.ai/app/settings", {
        headers: { Cookie: "gimik_session=valid" },
      }),
      params: {},
      context: {},
      url: new URL("https://app.gimik.ai/app/settings"),
      pattern: "/app/settings",
    });
    expect(settingsAfter.dataRequests[0].status).toBe("FULFILLED");

    const appDataAfter = await appLoader({
      request: new Request("https://app.gimik.ai/app", {
        headers: { Cookie: "gimik_session=valid" },
      }),
      params: {},
      context: {},
      url: new URL("https://app.gimik.ai/app"),
      pattern: "/app",
    });
    expect(appDataAfter.overdueDataRequestCount).toBe(0);
  });

  it("keeps data request open (PENDING) when export fails", async () => {
    const reqRecord = {
      id: "req_fail_1",
      tenantId: "tenant_a",
      action: "CUSTOMERS_DATA_REQUEST",
      resource: "shop-a.myshopify.com",
      metadataJson: JSON.stringify({
        status: "PENDING",
        dueAt: new Date(Date.now() + 86_400_000).toISOString(),
        customerIdentifiers: ["alice@example.com"],
      }),
      createdAt: new Date(),
    };
    mocks.requireDashboardAuth.mockResolvedValue({
      tenantId: "tenant_a",
      userId: "user_owner",
      role: "OWNER",
      platform: "STANDALONE",
    });
    mocks.auditFindFirst.mockResolvedValue(reqRecord);
    mocks.convFindMany.mockRejectedValue(new Error("DB connection lost"));

    await expect(
      exportLoader({
        request: new Request("https://app.gimik.ai/app/export/customer-data?requestId=req_fail_1"),
        params: { type: "customer-data" },
        context: {},
        url: new URL("https://app.gimik.ai/app/export/customer-data?requestId=req_fail_1"),
        pattern: "/app/export/:type",
      }),
    ).rejects.toThrow("DB connection lost");

    expect(mocks.auditUpdate).not.toHaveBeenCalled();
  });
});
