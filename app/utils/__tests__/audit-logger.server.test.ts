import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auditCreate: vi.fn(),
}));

vi.mock("../../db.server", () => ({
  default: {
    auditLog: { create: mocks.auditCreate },
  },
}));

import { recordAuditLog } from "../audit.server";
import { logError } from "../logger.server";

describe("recordAuditLog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("persists audit log with serialized metadata", async () => {
    mocks.auditCreate.mockResolvedValue({ id: "log_1" });
    await recordAuditLog({
      shopId: "shop_1",
      actor: "admin@test.myshopify.com",
      action: "WIDGET_UPDATED",
      resource: "WidgetConfig:shop_1",
      metadata: { isEnabled: true },
    });
    expect(mocks.auditCreate).toHaveBeenCalledWith({
      data: {
        shopId: "shop_1",
        tenantId: null,
        actor: "admin@test.myshopify.com",
        action: "WIDGET_UPDATED",
        resource: "WidgetConfig:shop_1",
        metadataJson: JSON.stringify({ isEnabled: true }),
      },
    });
  });

  it("swallows DB errors so primary flow is never broken", async () => {
    mocks.auditCreate.mockRejectedValue(new Error("DB down"));
    await expect(
      recordAuditLog({
        actor: "system",
        action: "TEST",
        resource: "Test:1",
      }),
    ).resolves.toBeUndefined();
  });
});

describe("logError", () => {
  const originalWebhook = process.env.ERROR_WEBHOOK_URL;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
    delete process.env.ERROR_WEBHOOK_URL;
  });

  afterEach(() => {
    if (originalWebhook !== undefined) {
      process.env.ERROR_WEBHOOK_URL = originalWebhook;
    } else {
      delete process.env.ERROR_WEBHOOK_URL;
    }
    globalThis.fetch = originalFetch;
  });

  it("logs structured JSON to console.error", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    logError("SYNC_FAILED", new Error("Boom"), { shopId: "s1" });
    expect(spy).toHaveBeenCalledTimes(1);
    const parsed = JSON.parse(spy.mock.calls[0][0] as string);
    expect(parsed.level).toBe("error");
    expect(parsed.event).toBe("SYNC_FAILED");
    expect(parsed.error.message).toBe("Boom");
    expect(parsed.shopId).toBe("s1");
  });

  it("posts alert to ERROR_WEBHOOK_URL when configured", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    process.env.ERROR_WEBHOOK_URL = "https://alerts.example.com/hook";
    const fetchMock = vi.fn().mockResolvedValue(new Response("ok"));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    logError("CRITICAL_ERR", "string error");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://alerts.example.com/hook");
  });
});
