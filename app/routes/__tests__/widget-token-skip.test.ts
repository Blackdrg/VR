import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tenantFindUnique: vi.fn(),
  faqFindMany: vi.fn(),
  productFindUnique: vi.fn(),
  recordAuditLog: vi.fn(),
}));

vi.mock("../../db.server", () => ({
  default: {
    tenant: { findUnique: mocks.tenantFindUnique },
    faqCache: { findMany: mocks.faqFindMany },
    productContext: { findUnique: mocks.productFindUnique },
    auditLog: { findMany: vi.fn().mockResolvedValue([]) },
  },
}));

vi.mock("../../utils/audit.server", () => ({
  recordAuditLog: mocks.recordAuditLog,
}));

import { loader as configLoader } from "../api.v1.widget.config";
import { action as impressionAction } from "../api.v1.widget.impression";
import { action as mcpAction } from "../api.ucp.mcp";

describe("REQUIRE_WIDGET_SESSION_TOKEN=true skipWidgetTokenCheck routes", () => {
  const origRequireToken = process.env.REQUIRE_WIDGET_SESSION_TOKEN;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.REQUIRE_WIDGET_SESSION_TOKEN = "true";
    mocks.tenantFindUnique.mockResolvedValue({
      id: "t1",
      planTier: "GROWTH",
      allowedOrigins: JSON.stringify(["https://store.example.com"]),
      shop: {
        id: "s1",
        shopDomain: "store.example.com",
        widgetConfig: {
          isEnabled: true,
          headingText: "Questions?",
          placeholderText: "Ask...",
          accentColor: "#111827",
          borderRadiusPx: 8,
          quickChips: JSON.stringify(["Shipping?"]),
        },
        policyContext: null,
      },
    });
    mocks.faqFindMany.mockResolvedValue([]);
    mocks.productFindUnique.mockResolvedValue(null);
    mocks.recordAuditLog.mockResolvedValue(undefined);
  });

  afterEach(() => {
    if (origRequireToken !== undefined) {
      process.env.REQUIRE_WIDGET_SESSION_TOKEN = origRequireToken;
    } else {
      delete process.env.REQUIRE_WIDGET_SESSION_TOKEN;
    }
  });

  it("returns 200 for config, impression, and MCP without x-gimik-widget-token when origin is allowed", async () => {
    const configReq = new Request(
      "https://app.example.com/api/v1/widget/config?productId=123",
      {
        headers: {
          origin: "https://store.example.com",
          "x-gimik-key": "pk_live_valid123",
        },
      },
    );
    const configRes = await configLoader({
      request: configReq,
      params: {},
      context: {},
      url: new URL(configReq.url),
      pattern: "/api/v1/widget/config",
    });
    expect(configRes.status).toBe(200);

    const impReq = new Request(
      "https://app.example.com/api/v1/widget/impression",
      {
        method: "POST",
        headers: {
          origin: "https://store.example.com",
          "x-gimik-key": "pk_live_valid123",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ count: 1, productId: "123" }),
      },
    );
    const impRes = await impressionAction({
      request: impReq,
      params: {},
      context: {},
      url: new URL(impReq.url),
      pattern: "/api/v1/widget/impression",
    });
    expect(impRes.status).toBe(200);

    const mcpReq = new Request("https://app.example.com/api/ucp/mcp", {
      method: "POST",
      headers: {
        origin: "https://store.example.com",
        "x-gimik-key": "pk_live_valid123",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    const mcpRes = await mcpAction({
      request: mcpReq,
      params: {},
      context: {},
      url: new URL(mcpReq.url),
      pattern: "/api/ucp/mcp",
    });
    expect(mcpRes.status).toBe(200);
  });

  it("still enforces Origin allowlist (403) when REQUIRE_WIDGET_SESSION_TOKEN=true", async () => {
    const req = new Request(
      "https://app.example.com/api/v1/widget/config?productId=123",
      {
        headers: {
          origin: "https://evil.example.com",
          "x-gimik-key": "pk_live_valid123",
        },
      },
    );
    const res = await configLoader({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/api/v1/widget/config",
    });
    expect(res.status).toBe(403);
  });
});
