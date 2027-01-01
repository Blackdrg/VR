import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tenantFindMany: vi.fn(),
  convMsgDeleteMany: vi.fn(),
  atcDeleteMany: vi.fn(),
  faqCacheDeleteMany: vi.fn(),
  authSessionDeleteMany: vi.fn(),
  magicLinkDeleteMany: vi.fn(),
  dlqDeleteMany: vi.fn(),
  authenticateWebhook: vi.fn(),
  withWebhookClaim: vi.fn((_req: Request, _topic: string, _shop: string, fn: () => Promise<Response>) => fn()),
  recordAuditLog: vi.fn(),
  cancelExternalSubscriptionIfAny: vi.fn(),
  shopFindUnique: vi.fn(),
  txSessionDeleteMany: vi.fn(),
  txShopUpdate: vi.fn(),
  txWidgetConfigUpdateMany: vi.fn(),
  txStoreConnectionUpdateMany: vi.fn(),
  txTenantUpdate: vi.fn(),
}));

vi.mock("../../shopify.server", () => ({
  authenticate: { webhook: mocks.authenticateWebhook },
}));
vi.mock("../../utils/webhook-dedup.server", () => ({
  withWebhookClaim: mocks.withWebhookClaim,
}));
vi.mock("../../utils/audit.server", () => ({
  recordAuditLog: mocks.recordAuditLog,
}));
vi.mock("../../services/billing.server", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../services/billing.server")>();
  return {
    ...actual,
    cancelExternalSubscriptionIfAny: mocks.cancelExternalSubscriptionIfAny,
  };
});
vi.mock("../../db.server", () => ({
  default: {
    tenant: { findMany: mocks.tenantFindMany },
    conversationMessage: { deleteMany: mocks.convMsgDeleteMany },
    questionLog: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    atcEvent: { deleteMany: mocks.atcDeleteMany },
    faqCache: { deleteMany: mocks.faqCacheDeleteMany },
    authSession: { deleteMany: mocks.authSessionDeleteMany },
    magicLinkToken: { deleteMany: mocks.magicLinkDeleteMany },
    deadLetterJob: { deleteMany: mocks.dlqDeleteMany },
    shop: { findUnique: mocks.shopFindUnique },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        session: { deleteMany: mocks.txSessionDeleteMany },
        shop: { update: mocks.txShopUpdate },
        widgetConfig: { updateMany: mocks.txWidgetConfigUpdateMany },
        storeConnection: { updateMany: mocks.txStoreConnectionUpdateMany },
        tenant: { update: mocks.txTenantUpdate },
      }),
  },
}));

import { action as retentionAction } from "../cron.retention-purge";
import { action as uninstallAction } from "../webhooks.app.uninstalled";

describe("cron.retention-purge & webhooks.app.uninstalled", () => {
  const origSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "cron_secret_test";
  });

  afterEach(() => {
    if (origSecret !== undefined) process.env.CRON_SECRET = origSecret;
    else delete process.env.CRON_SECRET;
  });

  it("rejects unauthorized retention-purge calls with 401", async () => {
    const req = new Request("https://app.test/cron/retention-purge", {
      method: "POST",
      headers: { Authorization: "Bearer wrong" },
    });
    const res = await retentionAction({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/cron/retention-purge",
    });
    expect(res.status).toBe(401);
  });

  it("purges expired tenant messages, ATC events, cache, sessions, and resolved DLQ jobs", async () => {
    mocks.tenantFindMany.mockResolvedValue([
      { id: "t1", retentionDays: 60, shop: { id: "s1" } },
    ]);
    mocks.convMsgDeleteMany.mockResolvedValue({ count: 12 });
    mocks.atcDeleteMany.mockResolvedValue({ count: 5 });
    mocks.faqCacheDeleteMany.mockResolvedValue({ count: 3 });
    mocks.authSessionDeleteMany.mockResolvedValue({ count: 1 });
    mocks.magicLinkDeleteMany.mockResolvedValue({ count: 2 });
    mocks.dlqDeleteMany.mockResolvedValue({ count: 1 });

    const req = new Request("https://app.test/cron/retention-purge", {
      method: "POST",
      headers: { Authorization: "Bearer cron_secret_test" },
    });
    const res = await retentionAction({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/cron/retention-purge",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      ok: true,
      purgedMessages: 12,
      purgedQuestionLogs: 0,
      purgedAtc: 5,
      purgedCache: 3,
    });
  });

  it("soft-disconnects shop, disables widget, cancels external billing, and logs audit on app/uninstalled", async () => {
    mocks.authenticateWebhook.mockResolvedValue({
      shop: "demo.myshopify.com",
      topic: "APP_UNINSTALLED",
    });
    mocks.withWebhookClaim.mockImplementation((_req: Request, _topic: string, _shop: string, fn: () => Promise<Response>) => fn());
    mocks.shopFindUnique.mockResolvedValue({ id: "s1", tenantId: "t1" });
    mocks.cancelExternalSubscriptionIfAny.mockResolvedValue({ canceled: true });

    const req = new Request("https://app.test/webhooks/app/uninstalled", {
      method: "POST",
    });
    const res = await uninstallAction({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/webhooks/app/uninstalled",
    });
    expect(res.status).toBe(200);
    expect(mocks.txSessionDeleteMany).toHaveBeenCalledWith({
      where: { shop: "demo.myshopify.com" },
    });
    expect(mocks.txWidgetConfigUpdateMany).toHaveBeenCalledWith({
      where: { shopId: "s1" },
      data: { isEnabled: false },
    });
    expect(mocks.cancelExternalSubscriptionIfAny).toHaveBeenCalledWith("t1");
    expect(mocks.recordAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "APP_UNINSTALLED" }),
    );
  });
});
