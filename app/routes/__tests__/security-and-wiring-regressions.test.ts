import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockDnsLookup,
  mockTenantFindUnique,
  mockRequireDashboardAuth,
  mockResolveAdminContext,
  mockRunAgentTurn,
  mockResolveExecutionMode,
  mockRefundExecutionCredits,
  mockRecordTenantUsageDaily,
  mockSendWeeklyDigestForShop,
  mockVerifyInternalOrCronAuth,
} = vi.hoisted(() => ({
  mockDnsLookup: vi.fn(),
  mockTenantFindUnique: vi.fn(),
  mockRequireDashboardAuth: vi.fn(),
  mockResolveAdminContext: vi.fn(),
  mockRunAgentTurn: vi.fn(),
  mockResolveExecutionMode: vi.fn(),
  mockRefundExecutionCredits: vi.fn(),
  mockRecordTenantUsageDaily: vi.fn(),
  mockSendWeeklyDigestForShop: vi.fn(),
  mockVerifyInternalOrCronAuth: vi.fn(),
}));

vi.mock("node:dns", () => ({
  default: { promises: { lookup: mockDnsLookup } },
  promises: { lookup: mockDnsLookup },
}));

vi.mock("../../db.server", () => ({
  default: {
    tenant: {
      findUnique: mockTenantFindUnique,
      delete: vi.fn(),
    },
    shop: { update: vi.fn() },
    storeConnection: { findFirst: vi.fn(async () => null) },
    helpdeskConnection: { findUnique: vi.fn(), upsert: vi.fn() },
    tenantMember: { upsert: vi.fn() },
  },
}));

vi.mock("../../services/auth.server", () => ({
  requireDashboardAuth: mockRequireDashboardAuth,
}));

vi.mock("../../utils/admin-session.server", () => ({
  resolveAdminContext: mockResolveAdminContext,
  assertRole: (ctx: { role: string }, allowed: readonly string[]) => {
    if (!allowed.includes(ctx.role)) {
      throw new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 });
    }
  },
}));

vi.mock("../../services/agent.server", () => ({
  runAgentTurn: mockRunAgentTurn,
}));

vi.mock("../../services/quota.server", () => ({
  resolveExecutionMode: mockResolveExecutionMode,
  refundExecutionCredits: mockRefundExecutionCredits,
}));

vi.mock("../../services/billing.server", async () => {
  const actual = await vi.importActual<typeof import("../../services/billing.server")>(
    "../../services/billing.server",
  );
  return {
    ...actual,
    recordTenantUsageDaily: mockRecordTenantUsageDaily,
  };
});

vi.mock("../../services/digest.server", () => ({
  sendWeeklyDigestForShop: mockSendWeeklyDigestForShop,
}));

vi.mock("../../utils/internal-auth.server", () => ({
  verifyInternalOrCronAuth: mockVerifyInternalOrCronAuth,
}));

vi.mock("../../utils/sdk-auth.server", async () => {
  const actual = await vi.importActual<typeof import("../../utils/sdk-auth.server")>(
    "../../utils/sdk-auth.server",
  );
  return {
    ...actual,
    authenticateSdkTenant: vi.fn(async () => ({
      ok: true,
      tenant: {
        id: "tenant_1",
        planTier: "GROWTH",
        supportEmail: "help@store.com",
        shop: {
          id: "shop_1",
          shopDomain: "demo.myshopify.com",
          supportEmail: "help@store.com",
          widgetConfig: { customInstructions: null },
        },
      },
    })),
  };
});

import {
  assertPublicDns,
  fetchAndExtractProductPage,
  isPrivateOrReservedIp,
  validatePublicProductUrl,
} from "../../services/pdp-auditor.server";
import { checkGlobalAuditLlmCap } from "../../services/ratelimit.server";
import { loader as pricingLoader, action as pricingAction } from "../pricing";
import { action as settingsAction } from "../app.settings";
import { action as channelsAction } from "../app.channels";
import { action as agentChatAction } from "../api.v1.agent.chat";
import { action as cronWorkerAction } from "../internal.tasks.cron-worker";

describe("Security & Wiring Regressions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDnsLookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
  });

  it("blocks IPv4-mapped IPv6, ULA IPv6, DNS rebinding, and HTTP 302 redirects to metadata IP", async () => {
    expect(isPrivateOrReservedIp("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("::ffff:169.254.169.254")).toBe(true);
    expect(isPrivateOrReservedIp("fd12:3456::1")).toBe(true);
    expect(validatePublicProductUrl("http://[::ffff:127.0.0.1]/x").ok).toBe(false);

    mockDnsLookup.mockResolvedValueOnce([{ address: "10.0.0.8", family: 4 }]);
    await expect(assertPublicDns("rebind.attacker.com")).rejects.toThrow(/Private/i);

    const https = (await import("node:https")).default;
    const { EventEmitter } = await import("node:events");
    const requested: string[] = [];
    const fetchSpy = vi.spyOn(https, "request").mockImplementation(((
      url: URL,
      _options: unknown,
      onResponse: (res: unknown) => void,
    ) => {
      requested.push(url.hostname);
      const res = Object.assign(new EventEmitter(), {
        statusCode: 302,
        headers: { location: "http://169.254.169.254/computeMetadata/v1/" },
      });
      return Object.assign(new EventEmitter(), {
        write: () => true,
        end: () => {
          onResponse(res);
          res.emit("end");
        },
      });
    }) as never);

    try {
      const valid = validatePublicProductUrl("https://evil.example.com/products/bag");
      expect(valid.ok).toBe(true);
      if (valid.ok) {
        await expect(fetchAndExtractProductPage(valid.url)).rejects.toThrow(/Private/i);
        expect(requested).not.toContain("169.254.169.254");
      }
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("enforces global daily audit LLM cap", async () => {
    const res1 = await checkGlobalAuditLlmCap(2);
    const res2 = await checkGlobalAuditLlmCap(2);
    const res3 = await checkGlobalAuditLlmCap(2);
    expect(res1.allowed).toBe(true);
    expect(res2.allowed).toBe(true);
    expect(res3.allowed).toBe(false);
  });

  it("blocks unauthenticated ?key=pk_live_... metadata leak and billing portal IDOR on /pricing", async () => {
    mockRequireDashboardAuth.mockRejectedValue(new Response("Unauthorized", { status: 302 }));
    const loaderData = await pricingLoader({
      request: new Request("https://app.example.com/pricing?key=pk_live_secret"),
      params: {},
      context: {},
    } as never);
    expect(loaderData.tenant).toBeNull();
    expect(mockTenantFindUnique).not.toHaveBeenCalled();

    const fd = new FormData();
    fd.set("intent", "portal");
    fd.set("publishableKey", "pk_live_secret");
    await expect(
      pricingAction({
        request: new Request("https://app.example.com/pricing", {
          method: "POST",
          body: fd,
        }),
        params: {},
        context: {},
      } as never),
    ).rejects.toBeInstanceOf(Response);
  });

  it("blocks VIEWER role with 403 on app.settings and app.channels mutations", async () => {
    mockResolveAdminContext.mockResolvedValue({
      platform: "STANDALONE",
      role: "VIEWER",
      userId: "user_viewer",
      tenantId: "tenant_1",
      shop: { id: "shop_1", shopDomain: "demo.local" },
      admin: null,
      shopDomain: "demo.local",
    });

    const fd = new FormData();
    fd.set("intent", "saveGeneral");

    let settingsErr: unknown;
    try {
      await settingsAction({
        request: new Request("https://app.example.com/app/settings", {
          method: "POST",
          body: fd,
        }),
        params: {},
        context: {},
      } as never);
    } catch (e) {
      settingsErr = e;
    }
    expect(settingsErr).toBeInstanceOf(Response);
    expect((settingsErr as Response).status).toBe(403);

    const chFd = new FormData();
    chFd.set("intent", "rotateKey");
    let chErr: unknown;
    try {
      await channelsAction({
        request: new Request("https://app.example.com/app/channels", {
          method: "POST",
          body: chFd,
        }),
        params: {},
        context: {},
      } as never);
    } catch (e) {
      chErr = e;
    }
    expect(chErr).toBeInstanceOf(Response);
    expect((chErr as Response).status).toBe(403);
  });

  it("refunds 2 credits in api.v1.agent.chat when runAgentTurn returns usedAi: false", async () => {
    mockResolveExecutionMode.mockResolvedValue({ mode: "FULL_AI", remaining: 100 });
    mockRunAgentTurn.mockResolvedValue({
      conversationId: "conv_1",
      reply: "Fallback",
      toolsUsed: [],
      checkoutUrl: null,
      inputTokens: 0,
      outputTokens: 0,
      model: "gemini-2.5-flash-lite",
      usedAi: false,
    });

    const res = await agentChatAction({
      request: new Request("https://app.example.com/api/v1/agent/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Does this fit a 16-inch laptop?" }),
      }),
      params: {},
      context: {},
    } as never);

    expect(res.status).toBe(200);
    expect(mockRefundExecutionCredits).toHaveBeenCalledWith("tenant_1", 2);
    expect(mockRecordTenantUsageDaily).not.toHaveBeenCalled();
  });

  it("calls sendWeeklyDigestForShop inside internal.tasks.cron-worker for weekly_digest", async () => {
    mockVerifyInternalOrCronAuth.mockResolvedValue({ ok: true });
    mockSendWeeklyDigestForShop.mockResolvedValue({ sent: true, digest: null });

    const res = await cronWorkerAction({
      request: new Request("https://app.example.com/internal/tasks/cron-worker", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ job: "weekly_digest", shopId: "shop_1" }),
      }),
      params: {},
      context: {},
    } as never);

    expect(res.status).toBe(200);
    expect(mockSendWeeklyDigestForShop).toHaveBeenCalledWith("shop_1");
  });
});
