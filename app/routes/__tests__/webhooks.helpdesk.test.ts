import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tenantFindUnique: vi.fn(),
  decryptCredentials: vi.fn(),
  saveCachedAnswer: vi.fn(),
  faqCacheUpdateMany: vi.fn(),
  questionLogCreate: vi.fn(),
}));

vi.mock("../../db.server", () => ({
  default: {
    tenant: { findUnique: mocks.tenantFindUnique },
    faqCache: { updateMany: mocks.faqCacheUpdateMany },
    questionLog: { create: mocks.questionLogCreate },
  },
}));
vi.mock("../../utils/crypto.server", () => ({
  decryptCredentials: mocks.decryptCredentials,
}));
vi.mock("../../services/cache.server", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../services/cache.server")>();
  return {
    ...actual,
    saveCachedAnswer: mocks.saveCachedAnswer,
  };
});

import { action } from "../webhooks.helpdesk";

describe("webhooks.helpdesk closed-ticket resolution loop", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.decryptCredentials.mockReturnValue({ apiKey: "hd_sec_123" });
    mocks.faqCacheUpdateMany.mockResolvedValue({ count: 1 });
    mocks.questionLogCreate.mockResolvedValue({ id: "draft_log_1" });
  });

  it("skips PRO tenants cleanly with 200", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      id: "t_pro",
      planTier: "PRO",
      shop: { id: "s1" },
      helpdeskConnection: { encryptedCredentials: "enc" },
    });

    const req = new Request(
      "https://app.test/webhooks/helpdesk?key=pk_live_1",
      {
        method: "POST",
        headers: { "x-gimik-webhook-secret": "hd_sec_123" },
        body: JSON.stringify({
          status: "closed",
          subject: "Sizing question",
          resolution: "Runs true to size.",
        }),
      },
    );
    const res = await action({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/webhooks/helpdesk",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      skipped: "growth_plan_required",
    });
    expect(mocks.saveCachedAnswer).not.toHaveBeenCalled();
  });

  it("redacts PII and saves draft FAQ + QuestionLog for GROWTH tenants", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      id: "t_growth",
      planTier: "GROWTH",
      shop: { id: "s1" },
      helpdeskConnection: { encryptedCredentials: "enc" },
    });

    const req = new Request(
      "https://app.test/webhooks/helpdesk?key=pk_live_1",
      {
        method: "POST",
        headers: { "x-gimik-webhook-secret": "hd_sec_123" },
        body: JSON.stringify({
          status: "resolved",
          subject: "Can john@example.com exchange size M?",
          resolution: "Yes, free 14-day size exchanges via support@store.com.",
        }),
      },
    );
    const res = await action({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/webhooks/helpdesk",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, draftLogId: "draft_log_1" });
    expect(mocks.saveCachedAnswer).toHaveBeenCalledWith(
      expect.objectContaining({
        originalQuestion: expect.not.stringContaining("john@example.com"),
      }),
    );
  });
});
