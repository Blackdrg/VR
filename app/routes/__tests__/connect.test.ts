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
    user: { upsert: vi.fn().mockResolvedValue({ id: "u-1" }) },
    tenantMember: { upsert: vi.fn().mockResolvedValue({}) },
    authSession: { create: vi.fn().mockResolvedValue({}) },
    pendingSignup: {
      create: vi.fn().mockResolvedValue({ id: "ps-1" }),
      findUnique: vi.fn().mockResolvedValue(null),
    },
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
      acceptTerms: "on",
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
      acceptTerms: "on",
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
    const rawRes = res as unknown as { data?: { embedSnippet: string }; embedSnippet?: string };
    expect(rawRes?.data ?? res).toMatchObject({
      verified: true,
      created: true,
      publishableKey: "pk_live_test123",
    });

    const snippet = rawRes?.data?.embedSnippet ?? rawRes.embedSnippet ?? "";
    const match = snippet.match(/src="([^"]+)"/);
    expect(match).not.toBeNull();
    const scriptUrl = match![1];
    const expectedBase = (process.env.SHOPIFY_APP_URL || "http://localhost:3000").replace(/\/+$/, "");
    expect(scriptUrl).toBe(`${expectedBase}/sdk/v1/gimik-sdk.js`);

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

  it("allows retry after failed domain check or failed tenant creation, while blocking concurrent reuse", async () => {
    const { loader } = await import("../connect");
    const makeVerifyReq = () =>
      new Request("https://app.gimik.ai/connect?token=raw_tok&signup=enc_payload");

    mocks.magicFindUnique.mockResolvedValue({
      id: "ml_retry",
      usedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });

    // 1. Failed domain check does not mark token used
    const pdpAuditor = await import("../../services/pdp-auditor.server");
    const verifySpy = vi.spyOn(pdpAuditor, "verifyDomainControl").mockResolvedValueOnce(false);
    const domainFailRes = await loader({
      request: makeVerifyReq(),
      params: {},
      context: {},
      url: new URL("https://app.gimik.ai/connect"),
      pattern: "/connect",
    });
    expect(domainFailRes).toMatchObject({ verified: false });
    expect(mocks.tenantCreate).not.toHaveBeenCalled();

    // 2. Failed tenant creation resets usedAt to null so owner can retry
    verifySpy.mockResolvedValueOnce(true);
    mocks.tenantCreate.mockRejectedValueOnce(new Error("Transient DB error"));
    await expect(
      loader({
        request: makeVerifyReq(),
        params: {},
        context: {},
        url: new URL("https://app.gimik.ai/connect"),
        pattern: "/connect",
      }),
    ).rejects.toThrow("Transient DB error");
    expect(mocks.magicUpdate).toHaveBeenCalledWith({
      where: { id: "ml_retry" },
      data: { usedAt: null },
    });

    // 3. Concurrent request where updateMany claims 0 rows is rejected
    const { default: db } = await import("../../db.server");
    (db.magicLinkToken.updateMany as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ count: 0 });
    verifySpy.mockResolvedValueOnce(true);
    const concurrentRes = await loader({
      request: makeVerifyReq(),
      params: {},
      context: {},
      url: new URL("https://app.gimik.ai/connect"),
      pattern: "/connect",
    });
    expect(concurrentRes).toEqual({
      verified: false,
      error: "Magic link has already been used.",
    });
  });

  it("returns a clear error on P2002 duplicate shopDomain without signing in", async () => {
    const req = makeFormRequest({
      intent: "verify",
      pendingId: "pending-1",
      signupToken: "valid-token",
    });
    const res = await action({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/connect",
    });
    expect((res as { error?: string }).error).toBeTruthy();
    expect(res).not.toHaveProperty("headers");
  });
});
