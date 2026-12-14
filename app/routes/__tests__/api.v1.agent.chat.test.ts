import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authenticateSdkTenant: vi.fn(),
  checkRateLimitAsync: vi.fn(),
  getClientIp: vi.fn(),
  runAgentTurn: vi.fn(),
  decryptCredentials: vi.fn(),
  checkTenantQuota: vi.fn(),
  incrementTenantUsage: vi.fn(),
  recordTenantUsageDaily: vi.fn(),
  resolveExecutionMode: vi.fn(),
  storeConnectionFindFirst: vi.fn(),
}));

vi.mock("../../utils/sdk-auth.server", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../utils/sdk-auth.server")>();
  return {
    ...actual,
    authenticateSdkTenant: mocks.authenticateSdkTenant,
  };
});
vi.mock("../../services/ratelimit.server", () => ({
  checkRateLimitAsync: mocks.checkRateLimitAsync,
  checkDailyTenantLlmCircuitBreaker: vi
    .fn()
    .mockResolvedValue({ allowed: true, count: 1, limit: 1000 }),
}));
vi.mock("../../utils/proxy-hmac.server", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../utils/proxy-hmac.server")>();
  return {
    ...actual,
    getClientIp: mocks.getClientIp,
  };
});
vi.mock("../../services/agent.server", () => ({
  runAgentTurn: mocks.runAgentTurn,
}));
vi.mock("../../services/billing.server", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../services/billing.server")>();
  return {
    ...actual,
    checkTenantQuota: mocks.checkTenantQuota,
    incrementTenantUsage: mocks.incrementTenantUsage,
    recordTenantUsageDaily: mocks.recordTenantUsageDaily,
  };
});
vi.mock("../../services/quota.server", () => ({
  resolveExecutionMode: mocks.resolveExecutionMode,
}));
vi.mock("../../utils/crypto.server", () => ({
  decryptCredentials: mocks.decryptCredentials,
}));
vi.mock("../../db.server", () => ({
  default: {
    storeConnection: { findFirst: mocks.storeConnectionFindFirst },
  },
}));

import { action, loader } from "../api.v1.agent.chat";

describe("api.v1.agent.chat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getClientIp.mockReturnValue("1.2.3.4");
    mocks.checkRateLimitAsync.mockResolvedValue({
      allowed: true,
      remaining: 9,
      resetMs: 60_000,
    });
    mocks.checkTenantQuota.mockResolvedValue({
      allowed: true,
      limitReached: false,
      tenant: null,
    });
    mocks.resolveExecutionMode.mockResolvedValue({
      mode: "FULL_AI",
      remaining: 2998,
    });
  });

  it("handles OPTIONS preflight via loader with 204 and CORS headers", async () => {
    const req = new Request("https://app.example.com/api/v1/agent/chat", {
      method: "OPTIONS",
      headers: { origin: "https://woo.example.com" },
    });
    const res = await loader({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/api/v1/agent/chat",
    });
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://woo.example.com",
    );
  });

  it("returns 400 when message is empty or > 500 chars", async () => {
    mocks.authenticateSdkTenant.mockResolvedValue({
      ok: true,
      tenant: { id: "t1", shop: { id: "s1", shopDomain: "woo.example.com" } },
    });

    const req = new Request("https://app.example.com/api/v1/agent/chat", {
      method: "POST",
      body: JSON.stringify({ message: "   " }),
    });
    const res = await action({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/api/v1/agent/chat",
    });
    expect(res.status).toBe(400);
  });

  it("resolves primary StoreConnection platform and credentials for runAgentTurn", async () => {
    mocks.authenticateSdkTenant.mockResolvedValue({
      ok: true,
      tenant: {
        id: "t_woo",
        supportEmail: "help@woo.example.com",
        shop: {
          id: "s_woo",
          shopDomain: "woo.example.com",
          widgetConfig: { customInstructions: "Friendly tone" },
        },
      },
    });
    mocks.storeConnectionFindFirst.mockResolvedValue({
      platform: "WOOCOMMERCE",
      storeUrl: "https://woo.example.com",
      externalStoreId: "woo.example.com",
      credentialsEnc: "enc_blob",
    });
    mocks.decryptCredentials.mockReturnValue({
      consumerKey: "ck_123",
      consumerSecret: "cs_456",
    });
    mocks.runAgentTurn.mockResolvedValue({
      conversationId: "conv_1",
      reply: "Size M is in stock!",
      toolsUsed: ["check_variant_availability"],
      checkoutUrl: null,
      inputTokens: 50,
      outputTokens: 15,
      model: "gemini-2.5-flash-lite",
    });

    const req = new Request("https://app.example.com/api/v1/agent/chat", {
      method: "POST",
      body: JSON.stringify({ productId: "77", message: "Is size M in stock?" }),
    });
    const res = await action({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/api/v1/agent/chat",
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.reply).toBe("Size M is in stock!");
    expect(mocks.runAgentTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        platform: "WOOCOMMERCE",
        adapterContext: expect.objectContaining({
          storeUrl: "https://woo.example.com",
          credentials: {
            consumerKey: "ck_123",
            consumerSecret: "cs_456",
          },
        }),
      }),
    );
  });

  it("blocks PRO tenants with 403 on multi-turn agent chat", async () => {
    mocks.authenticateSdkTenant.mockResolvedValue({
      ok: true,
      origin: "https://woo.example.com",
      tenant: {
        id: "t_pro",
        planTier: "PRO",
        shop: { id: "s_pro", shopDomain: "pro.example.com" },
      },
    });
    const req = new Request("https://app.example.com/api/v1/agent/chat", {
      method: "POST",
      body: JSON.stringify({ message: "Hello?" }),
    });
    const res = await action({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/api/v1/agent/chat",
    });
    expect(res.status).toBe(403);
  });
});
