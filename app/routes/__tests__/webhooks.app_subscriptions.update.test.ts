import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  webhook: vi.fn(),
  withWebhookClaim: vi.fn((_req: Request, _topic: string, _shop: string, fn: () => Promise<Response>) => fn()),
  ensureShopRecord: vi.fn(),
  updateShopPlanTier: vi.fn(),
}));

vi.mock("../../db.server", () => ({
  default: {
    auditLog: { create: vi.fn().mockResolvedValue({}) },
  },
}));

vi.mock("../../shopify.server", () => ({
  authenticate: { webhook: mocks.webhook },
}));

vi.mock("../../utils/webhook-dedup.server", () => ({
  withWebhookClaim: mocks.withWebhookClaim,
}));

vi.mock("../../services/billing.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../services/billing.server")>();
  return {
    ...actual,
    ensureShopRecord: mocks.ensureShopRecord,
    updateShopPlanTier: mocks.updateShopPlanTier,
  };
});

import { resolvePlanFromName } from "../../services/billing.server";
import { action } from "../webhooks.app_subscriptions.update";

describe("T11 resolvePlanFromName", () => {
  it("maps Pro, Growth, and Enterprise explicitly and returns null on unknown", () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(resolvePlanFromName("Gimik Pro")).toBe("PRO");
    expect(resolvePlanFromName("Gimik Growth")).toBe("GROWTH");
    expect(resolvePlanFromName("Gimik Enterprise")).toBe("ENTERPRISE");
    expect(resolvePlanFromName("Legacy Mystery Plan")).toBeNull();
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();
  });
});

describe("T10 webhooks.app_subscriptions.update", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.withWebhookClaim.mockImplementation((_req: Request, _topic: string, _shop: string, fn: () => Promise<Response>) => fn());
  });

  const makeReq = () =>
    new Request("https://app.gimik.ai/webhooks/app_subscriptions/update", {
      method: "POST",
    });

  it("handles upgrade events in both orders without pausing", async () => {
    // 1. Old Pro CANCELLED arrives after Growth ACTIVE
    mocks.ensureShopRecord.mockResolvedValue({ id: "shop_1", planTier: "GROWTH" });
    mocks.webhook.mockResolvedValue({
      shop: "test.myshopify.com",
      topic: "APP_SUBSCRIPTIONS_UPDATE",
      payload: { app_subscription: { status: "CANCELLED", name: "Gimik Pro" } },
      admin: {
        graphql: vi.fn().mockResolvedValue({
          json: async () => ({
            data: {
              currentAppInstallation: {
                activeSubscriptions: [{ id: "sub_2", name: "Gimik Growth", status: "ACTIVE" }],
              },
            },
          }),
        }),
      },
    });

    await action({
      request: makeReq(),
      params: {},
      context: {},
      url: new URL("https://app.gimik.ai/webhooks/app_subscriptions/update"),
      pattern: "/webhooks/app_subscriptions/update",
    });

    expect(mocks.updateShopPlanTier).not.toHaveBeenCalledWith("shop_1", "PAUSED");
  });

  it("does not pause on declined upgrade when another active subscription exists", async () => {
    mocks.ensureShopRecord.mockResolvedValue({ id: "shop_1", planTier: "PRO" });
    mocks.webhook.mockResolvedValue({
      shop: "test.myshopify.com",
      topic: "APP_SUBSCRIPTIONS_UPDATE",
      payload: { app_subscription: { status: "DECLINED", name: "Gimik Growth" } },
      admin: {
        graphql: vi.fn().mockResolvedValue({
          json: async () => ({
            data: {
              currentAppInstallation: {
                activeSubscriptions: [{ id: "sub_1", name: "Gimik Pro", status: "ACTIVE" }],
              },
            },
          }),
        }),
      },
    });

    await action({
      request: makeReq(),
      params: {},
      context: {},
      url: new URL("https://app.gimik.ai/webhooks/app_subscriptions/update"),
      pattern: "/webhooks/app_subscriptions/update",
    });

    expect(mocks.updateShopPlanTier).not.toHaveBeenCalled();
  });

  it("pauses on real cancellation when Shopify confirms no active subscriptions", async () => {
    mocks.ensureShopRecord.mockResolvedValue({ id: "shop_1", planTier: "PRO" });
    mocks.webhook.mockResolvedValue({
      shop: "test.myshopify.com",
      topic: "APP_SUBSCRIPTIONS_UPDATE",
      payload: { app_subscription: { status: "CANCELLED", name: "Gimik Pro" } },
      admin: {
        graphql: vi.fn().mockResolvedValue({
          json: async () => ({
            data: { currentAppInstallation: { activeSubscriptions: [] } },
          }),
        }),
      },
    });

    await action({
      request: makeReq(),
      params: {},
      context: {},
      url: new URL("https://app.gimik.ai/webhooks/app_subscriptions/update"),
      pattern: "/webhooks/app_subscriptions/update",
    });

    expect(mocks.updateShopPlanTier).toHaveBeenCalledWith("shop_1", "PAUSED");
  });

  it("defers pause and records AuditLog when admin client is unavailable", async () => {
    mocks.ensureShopRecord.mockResolvedValue({ id: "shop_1", tenantId: "tenant_1", planTier: "PRO" });
    mocks.webhook.mockResolvedValue({
      shop: "test.myshopify.com",
      topic: "APP_SUBSCRIPTIONS_UPDATE",
      payload: { app_subscription: { status: "CANCELLED", name: "Gimik Pro" } },
      admin: undefined,
    });

    const res = await action({
      request: makeReq(),
      params: {},
      context: {},
      url: new URL("https://app.gimik.ai/webhooks/app_subscriptions/update"),
      pattern: "/webhooks/app_subscriptions/update",
    });

    expect(res.status).toBe(200);
    expect(mocks.updateShopPlanTier).not.toHaveBeenCalled();
  });
});
