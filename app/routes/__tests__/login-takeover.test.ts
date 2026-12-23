import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = {
  createMagicLink: vi.fn(),
  checkRateLimitAsync: vi.fn(),
};

vi.mock("../../db.server", () => ({
  default: {
    tenant: { findUnique: vi.fn() },
  },
}));

vi.mock("../../utils/auth-context.server", () => ({
  createMagicLink: mocks.createMagicLink,
  getDashboardSession: vi.fn().mockResolvedValue(null),
  getTrustedOrigin: vi.fn().mockReturnValue("http://localhost:3000"),
}));

vi.mock("../../services/ratelimit.server", () => ({
  checkRateLimitAsync: mocks.checkRateLimitAsync,
}));

describe("login.tsx workspace takeover protection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.checkRateLimitAsync.mockResolvedValue({ allowed: true });
    mocks.createMagicLink.mockResolvedValue({
      sent: true,
      devMagicUrl: "http://localhost:3000/auth/magic?token=abc",
    });
  });

  it("ignores publishableKey and never passes a tenantId to createMagicLink", async () => {
    const { action } = await import("../login");
    const form = new FormData();
    form.set("email", "attacker@evil.com");
    form.set("publishableKey", "pk_live_victim_public_key");

    const req = new Request("http://localhost:3000/login", {
      method: "POST",
      body: form,
    });

    await action({ request: req, params: {}, context: {} } as never);

    expect(mocks.createMagicLink).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "attacker@evil.com",
        tenantId: null,
      }),
    );
  });
});
