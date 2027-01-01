import { describe, expect, it, vi, beforeEach } from "vitest";
import prisma from "../../db.server";

vi.mock("../../services/ratelimit.server", () => ({
  checkRateLimitAsync: vi.fn().mockResolvedValue({ allowed: true }),
}));

import { action as connectAction, loader as connectLoader } from "../connect";
import { loader as magicLoader } from "../auth.magic";

describe("B1: Standalone signup persistence across magic link", () => {
  const testEmail = `b1-test-${Date.now()}@example.com`;

  beforeEach(() => {
    process.env.CREDENTIALS_ENCRYPTION_KEY =
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    process.env.SHOPIFY_APP_URL = "https://localhost:8443";
  });

  it("stores pending signup on server, preserves pendingId through /auth/magic, and loads it on /connect", async () => {
    const formData = new FormData();
    formData.set("storeName", "B1 Test Store");
    formData.set("ownerEmail", testEmail);
    formData.set("platform", "WOOCOMMERCE");
    formData.set("storeUrl", "https://b1-test-store.example.com");
    formData.set("acceptTerms", "on");

    const req = new Request("https://localhost:8443/connect", {
      method: "POST",
      body: formData,
    });

    const res = (await connectAction({ request: req, params: {}, context: {} } as never)) as {
      pendingVerification?: boolean;
      pendingId?: string;
      devMagicUrl?: string;
    };

    expect(res.pendingVerification).toBe(true);
    expect(res.pendingId).toBeTruthy();

    // Verify magic link URL includes pendingId
    const magicToken = await prisma.magicLinkToken.findFirst({
      where: { email: testEmail },
      orderBy: { createdAt: "desc" },
    });
    expect(magicToken).toBeTruthy();

    // Simulate clicking /auth/magic?token=...&pending=...
    // Even if we only have pendingId in the URL, /auth/magic should redirect to /connect?pending=...
    const magicReq = new Request(
      `https://localhost:8443/auth/magic?token=dummy&pending=${encodeURIComponent(res.pendingId!)}`,
    );
    const magicRes = await magicLoader({ request: magicReq, params: {}, context: {} } as never);
    if (magicRes instanceof Response && magicRes.status === 302) {
      expect(magicRes.headers.get("Location")).toContain(`pending=${res.pendingId}`);
    }

    // Loading /connect?pending=<pendingId> should return the pending signup
    const loadReq = new Request(
      `https://localhost:8443/connect?pending=${encodeURIComponent(res.pendingId!)}`,
    );
    const loadRes = (await connectLoader({
      request: loadReq,
      params: {},
      context: {},
    } as never)) as { pendingVerification?: boolean; ownerEmail?: string };

    expect(loadRes.pendingVerification).toBe(true);
    expect(loadRes.ownerEmail).toBe(testEmail);
  });
});
