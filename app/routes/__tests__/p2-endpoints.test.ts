import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  verifyInternalOrCronAuth: vi.fn(),
  authenticateSdkTenant: vi.fn(),
  recordAuditLog: vi.fn(),
  storeConnectionFindMany: vi.fn(),
  storeConnectionUpdate: vi.fn(),
  deadLetterJobFindMany: vi.fn(),
  deadLetterJobUpdate: vi.fn(),
  syncCatalog: vi.fn(),
  parseProductWebhook: vi.fn(),
  upsertNormalizedProducts: vi.fn(),
}));

vi.mock("../../utils/internal-auth.server", () => ({
  verifyInternalOrCronAuth: mocks.verifyInternalOrCronAuth,
}));

vi.mock("../../utils/sdk-auth.server", () => ({
  authenticateSdkTenant: mocks.authenticateSdkTenant,
  buildSdkCorsHeaders: () => ({ "Content-Type": "application/json" }),
}));

vi.mock("../../utils/audit.server", () => ({
  recordAuditLog: mocks.recordAuditLog,
}));

vi.mock("../../adapters/registry", () => ({
  getCommerceAdapter: () => ({
    syncCatalog: mocks.syncCatalog,
    parseProductWebhook: mocks.parseProductWebhook,
  }),
}));

vi.mock("../../adapters/catalog-store.server", () => ({
  upsertNormalizedProducts: mocks.upsertNormalizedProducts,
}));

vi.mock("../../db.server", () => ({
  default: {
    storeConnection: {
      findMany: mocks.storeConnectionFindMany,
      update: mocks.storeConnectionUpdate,
    },
    deadLetterJob: {
      findMany: mocks.deadLetterJobFindMany,
      update: mocks.deadLetterJobUpdate,
    },
  },
}));

import { action as impressionAction } from "../api.v1.widget.impression";
import { action as cronSyncAction } from "../cron.catalog-sync";
import { action as dlqAction, loader as dlqLoader } from "../internal.dlq";

describe("P2 endpoints: impression, cron.catalog-sync, internal.dlq", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("records batched widget impressions via api.v1.widget.impression", async () => {
    mocks.authenticateSdkTenant.mockResolvedValue({
      ok: true,
      tenant: { id: "t1" },
    });

    const req = new Request("https://app.test/api/v1/widget/impression", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-gimik-key": "pk_live_1" },
      body: JSON.stringify({ count: 5, productId: "gid://shopify/Product/10" }),
    });

    const res = await impressionAction({ request: req, params: {}, context: {} } as never);
    expect(res.status).toBe(200);
    expect(mocks.recordAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "t1",
        action: "WIDGET_IMPRESSION_BATCH",
        metadata: { count: 5 },
      }),
    );

    // Also supports text/plain;charset=UTF-8 from navigator.sendBeacon
    const beaconReq = new Request("https://app.test/api/v1/widget/impression", {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8", "x-gimik-key": "pk_live_1" },
      body: JSON.stringify({ count: 3, productId: "gid://shopify/Product/20" }),
    });
    const beaconRes = await impressionAction({ request: beaconReq, params: {}, context: {} } as never);
    expect(beaconRes.status).toBe(200);

    // Invalid JSON returns 400
    const badReq = new Request("https://app.test/api/v1/widget/impression", {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8", "x-gimik-key": "pk_live_1" },
      body: "{bad-json",
    });
    const badRes = await impressionAction({ request: badReq, params: {}, context: {} } as never);
    expect(badRes.status).toBe(400);
  });

  it("syncs BigCommerce & Custom Feed connections on cron.catalog-sync", async () => {
    mocks.verifyInternalOrCronAuth.mockResolvedValue(true);
    mocks.storeConnectionFindMany.mockResolvedValue([
      {
        id: "conn_1",
        platform: "BIGCOMMERCE",
        storeUrl: "https://bc.example.com",
        externalStoreId: "bc_1",
        credentialsEnc: null,
      },
    ]);
    mocks.syncCatalog.mockResolvedValue({ syncedCount: 12 });

    const req = new Request("https://app.test/cron/catalog-sync", {
      method: "POST",
    });
    const res = await cronSyncAction({ request: req, params: {}, context: {} } as never);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { processed: number; results: Array<{ syncedCount: number }> };
    expect(body.processed).toBe(1);
    expect(body.results[0].syncedCount).toBe(12);
    expect(mocks.storeConnectionUpdate).toHaveBeenCalled();
  });

  it("lists and replays DeadLetterJob records via internal.dlq", async () => {
    mocks.verifyInternalOrCronAuth.mockResolvedValue(true);
    mocks.deadLetterJobFindMany.mockResolvedValue([
      {
        id: "dlq_1",
        queueName: "webhooks",
        taskName: "task_1",
        payload: { shopId: "s1", platform: "SHOPIFY", body: { id: 1 } },
        error: "timeout",
        attempts: 5,
        resolvedAt: null,
      },
    ]);
    mocks.parseProductWebhook.mockReturnValue({ externalProductId: "gid://shopify/Product/1" });

    const listReq = new Request("https://app.test/internal/dlq", { method: "GET" });
    const listRes = await dlqLoader({ request: listReq, params: {}, context: {} } as never);
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { count: number };
    expect(listBody.count).toBe(1);

    const replayReq = new Request("https://app.test/internal/dlq", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "dlq_1" }),
    });
    const replayRes = await dlqAction({ request: replayReq, params: {}, context: {} } as never);
    expect(replayRes.status).toBe(200);
    expect(mocks.upsertNormalizedProducts).toHaveBeenCalled();
    expect(mocks.deadLetterJobUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "dlq_1" } }),
    );
  });
});
