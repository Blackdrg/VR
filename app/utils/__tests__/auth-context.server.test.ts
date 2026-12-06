import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  magicCreate: vi.fn(),
  magicFindUnique: vi.fn(),
  magicUpdate: vi.fn(),
  userUpsert: vi.fn(),
  memberUpsert: vi.fn(),
  memberFindUnique: vi.fn(),
  tenantFindUnique: vi.fn(),
  sessionCreate: vi.fn(),
  sessionFindUnique: vi.fn(),
}));

vi.mock("../../db.server", () => ({
  default: {
    magicLinkToken: {
      create: mocks.magicCreate,
      findUnique: mocks.magicFindUnique,
      update: mocks.magicUpdate,
    },
    user: { upsert: mocks.userUpsert },
    tenantMember: {
      upsert: mocks.memberUpsert,
      findUnique: mocks.memberFindUnique,
    },
    tenant: { findUnique: mocks.tenantFindUnique },
    authSession: {
      create: mocks.sessionCreate,
      findUnique: mocks.sessionFindUnique,
    },
  },
}));

import {
  SESSION_COOKIE_NAME,
  createMagicLink,
  hashToken,
  resolveStandaloneSession,
  verifyMagicLinkAndCreateSession,
} from "../auth-context.server";

describe("auth-context.server", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.RESEND_API_KEY;
  });

  it("creates a single-use hashed magic link token", async () => {
    mocks.magicCreate.mockResolvedValue({ id: "ml_1" });
    const res = await createMagicLink({
      email: "Founder@Store.com",
      origin: "https://app.gimik.test",
      tenantId: "t1",
    });
    expect(res.sent).toBe(false);
    expect(res.devMagicUrl).toContain("https://app.gimik.test/auth/magic?token=");
    expect(mocks.magicCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        email: "founder@store.com",
        tenantId: "t1",
      }),
    });
  });

  it("rejects expired or already-used magic link tokens", async () => {
    mocks.magicFindUnique.mockResolvedValue({
      id: "ml_expired",
      email: "a@b.com",
      expiresAt: new Date(Date.now() - 1000),
      usedAt: null,
    });
    const res = await verifyMagicLinkAndCreateSession("raw_tok");
    expect(res).toEqual({ ok: false, error: "Magic link is invalid or expired." });
  });

  it("verifies valid magic link and issues HttpOnly session cookie", async () => {
    mocks.magicFindUnique.mockResolvedValue({
      id: "ml_ok",
      email: "a@b.com",
      tenantId: "t1",
      expiresAt: new Date(Date.now() + 60_000),
      usedAt: null,
    });
    mocks.userUpsert.mockResolvedValue({ id: "u1", email: "a@b.com" });
    mocks.tenantFindUnique.mockResolvedValue({ publishableKey: "pk_live_1" });

    const res = await verifyMagicLinkAndCreateSession("valid_raw");
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.cookieHeader).toContain(`${SESSION_COOKIE_NAME}=`);
      expect(res.cookieHeader).toContain("HttpOnly");
      expect(res.cookieHeader).toContain("SameSite=Lax");
    }
  });

  it("resolves standalone session from HttpOnly cookie", async () => {
    const raw = "sess_123";
    mocks.sessionFindUnique.mockResolvedValue({
      userId: "u1",
      tenantId: "t1",
      tokenHash: hashToken(raw),
      expiresAt: new Date(Date.now() + 60_000),
    });
    mocks.memberFindUnique.mockResolvedValue({ role: "OWNER" });

    const req = new Request("https://app.gimik.test/pricing", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${raw}` },
    });
    const ctx = await resolveStandaloneSession(req);
    expect(ctx).toEqual({
      userId: "u1",
      tenantId: "t1",
      role: "OWNER",
      platform: "STANDALONE",
    });
  });
});
