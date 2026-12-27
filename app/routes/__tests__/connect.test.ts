import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tenantCreate: vi.fn(),
  magicFindUnique: vi.fn(),
  magicUpdate: vi.fn(),
  recordAuditLog: vi.fn(),
  encryptCredentials: vi.fn(),
  decryptCredentials: vi.fn(),
  generatePublishableKey: vi.fn(),
}));

vi.mock("../../db.server", () => ({
  default: {
    tenant: { create: mocks.tenantCreate },
    magicLinkToken: {
      create: vi.fn().mockResolvedValue({}),
      findUnique: mocks.magicFindUnique,
      update: mocks.magicUpdate,
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  },
}));
vi.mock("../../utils/audit.server", () => ({
  recordAuditLog: mocks.recordAuditLog,
}));
vi.mock("../../utils/crypto.server", () => ({
  encryptCredentials: mocks.encryptCredentials,
  decryptCredentials: mocks.decryptCredentials,
}));
vi.mock("../../utils/sdk-auth.server", () => ({
  generatePublishableKey: mocks.generatePublishableKey,
}));
vi.mock("node:dns/promises", () => ({
  default: {
    resolveTxt: vi.fn().mockResolvedValue([["gimik-verify=tok_123"]]),
  },
}));
vi.mock("node:dns", () => ({
  default: {
    promises: {
      resolveTxt: vi.fn().mockResolvedValue([["gimik-verify=tok_123"]]),
    },
  },
}));

import { action, loader } from "../connect";
import { verifyDomainControl } from "../../services/pdp-auditor.server";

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

  it("defers Tenant/trial/key creation until email and domain are verified", async () => {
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

    expect(mocks.tenantCreate).not.toHaveBeenCalled();
    expect(res).toMatchObject({
      pendingVerification: true,
      ownerEmail: "founder@acme.com",
      parsedHost: "outdoor.example.com",
    });
    expect(res).not.toHaveProperty("publishableKey");
  });

  it("creates Tenant, Shop, StoreConnection and returns valid /sdk/v1/gimik-sdk.js snippet after verification", async () => {
    mocks.decryptCredentials.mockReturnValue({
      payload: JSON.stringify({
        storeName: "Acme Outdoor",
        ownerEmail: "founder@acme.com",
        platform: "WOOCOMMERCE",
        storeUrl: "https://outdoor.example.com",
        parsedHost: "outdoor.example.com",
        allowedOrigins: "https://outdoor.example.com",
        credentialsEnc: "enc_payload",
        domainVerifyToken: "tok_123",
        expiresAt: Date.now() + 60_000,
      }),
    });
    mocks.magicFindUnique.mockResolvedValue({
      id: "ml_1",
      usedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    mocks.magicUpdate.mockResolvedValue({});

    const req = new Request("https://app.gimik.ai/connect?token=raw_tok&signup=enc_signup");
    const res = await loader({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/connect",
    });

    expect(mocks.tenantCreate).toHaveBeenCalledTimes(1);
    expect(res).toMatchObject({
      verified: true,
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

  it("verifyDomainControl refuses localhost and metadata IPs (SSRF)", async () => {
    expect(await verifyDomainControl("127.0.0.1", "tok_123")).toBe(false);
    expect(await verifyDomainControl("169.254.169.254", "tok_123")).toBe(false);
    expect(await verifyDomainControl("localhost", "tok_123")).toBe(false);
  });
});
