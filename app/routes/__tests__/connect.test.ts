import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tenantCreate: vi.fn(),
  recordAuditLog: vi.fn(),
  encryptCredentials: vi.fn(),
  generatePublishableKey: vi.fn(),
}));

vi.mock("../../db.server", () => ({
  default: {
    tenant: { create: mocks.tenantCreate },
    magicLinkToken: { create: vi.fn().mockResolvedValue({}) },
  },
}));
vi.mock("../../utils/audit.server", () => ({
  recordAuditLog: mocks.recordAuditLog,
}));
vi.mock("../../utils/crypto.server", () => ({
  encryptCredentials: mocks.encryptCredentials,
}));
vi.mock("../../utils/sdk-auth.server", () => ({
  generatePublishableKey: mocks.generatePublishableKey,
}));

import { action } from "../connect";

function makeFormRequest(fields: Record<string, string>) {
  const formData = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    formData.set(k, v);
  }
  return new Request("https://app.gimik.ai/connect", {
    method: "POST",
    body: formData,
  });
}

describe("connect route action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.generatePublishableKey.mockReturnValue("pk_live_test123");
    mocks.encryptCredentials.mockReturnValue("enc_payload");
    mocks.tenantCreate.mockResolvedValue({ id: "tenant_1" });
  });

  it("returns validation error when storeName or storeUrl is missing", async () => {
    const req = makeFormRequest({ storeName: "", storeUrl: "" });
    const res = await action({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/connect",
    });
    expect(res).toEqual({ error: "Store name and Store URL are required." });
  });

  it("returns validation error for invalid URL", async () => {
    const req = makeFormRequest({
      storeName: "Acme",
      ownerEmail: "founder@acme.com",
      storeUrl: "not-a-valid-url",
    });
    const res = await action({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/connect",
    });
    expect(res).toEqual({ error: "Please enter a valid https:// Store URL." });
  });

  it("creates Tenant, linked Shop, StoreConnection, and returns embed snippet", async () => {
    const req = makeFormRequest({
      storeName: "Acme Outdoor",
      ownerEmail: "founder@acme.com",
      platform: "WOOCOMMERCE",
      storeUrl: "https://outdoor.example.com",
      allowedOrigin: "https://outdoor.example.com",
      apiKeyOrToken: "ck_abc",
      apiSecret: "cs_xyz",
    });
    const res = await action({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/connect",
    });

    expect(mocks.tenantCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        name: "Acme Outdoor",
        publishableKey: "pk_live_test123",
        planTier: "PRO",
        monthlyQuestionCap: 3000,
        subscriptionStatus: "TRIALING",
        shop: {
          create: {
            shopDomain: "outdoor.example.com",
            planTier: "PRO",
            monthlyQuestionCap: 3000,
          },
        },
        storeConnections: {
          create: expect.objectContaining({
            platform: "WOOCOMMERCE",
            externalStoreId: "outdoor.example.com",
            storeUrl: "https://outdoor.example.com",
            credentialsEnc: "enc_payload",
          }),
        },
      }),
    });
    expect(mocks.recordAuditLog).toHaveBeenCalledTimes(1);
    expect(res).toMatchObject({
      created: true,
      publishableKey: "pk_live_test123",
    });

    const snippet = (res as { embedSnippet: string }).embedSnippet;
    const match = snippet.match(/src="([^"]+)"/);
    expect(match).not.toBeNull();
    const scriptUrl = match![1];
    expect(scriptUrl).toBe("https://app.gimik.ai/sdk/v1/gimik-sdk.js");

    const { loader: sdkLoader } = await import("../sdk.v1.gimik-sdk[.]js");
    const sdkRes = await sdkLoader({
      request: new Request(scriptUrl),
      params: {},
      context: {},
      url: new URL(scriptUrl),
      pattern: "/sdk/v1/gimik-sdk.js",
    });
    expect(sdkRes.status).toBe(200);
  });
});
