import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tenantFindMany: vi.fn(),
  auditFindMany: vi.fn(),
  auditCreate: vi.fn(),
}));

vi.mock("../../db.server", () => ({
  default: {
    tenant: { findMany: mocks.tenantFindMany },
    auditLog: {
      findMany: mocks.auditFindMany,
      create: mocks.auditCreate,
    },
  },
}));

import { runOnboardingEmailSequence } from "../onboarding-emails.server";

describe("onboarding-emails.server", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.RESEND_API_KEY = "re_test_123";
  });

  it("skips Day 2 email if already recorded in AuditLog and records newly sent Day 0 email", async () => {
    const now = new Date("2026-12-07T10:00:00Z");
    mocks.tenantFindMany.mockResolvedValue([
      {
        id: "t_day0",
        name: "Fresh Store",
        supportEmail: "owner0@store.test",
        hasTestedSandbox: false,
        subscriptionStatus: "TRIALING",
        createdAt: new Date("2026-12-07T08:00:00Z"),
        shop: null,
      },
      {
        id: "t_day2",
        name: "Day2 Store",
        supportEmail: "owner2@store.test",
        hasTestedSandbox: true,
        subscriptionStatus: "TRIALING",
        createdAt: new Date("2026-12-05T08:00:00Z"),
        shop: { id: "s2", widgetConfig: { isEnabled: false } },
      },
    ]);

    mocks.auditFindMany.mockResolvedValue([
      { tenantId: "t_day2", resource: "day_2" },
    ]);
    mocks.auditCreate.mockResolvedValue({});
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "email_1" }), { status: 200 }),
    );

    const res = await runOnboardingEmailSequence(now);

    expect(res).toEqual({ evaluated: 2, queued: 1, sent: 1 });
    expect(mocks.auditCreate).toHaveBeenCalledWith({
      data: {
        tenantId: "t_day0",
        actor: "system:cron",
        action: "onboarding_email_sent",
        resource: "day_0",
      },
    });
  });
});
