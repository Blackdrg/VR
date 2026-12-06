import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  shopFindMany: vi.fn(),
  questionCount: vi.fn(),
  questionFindMany: vi.fn(),
}));

vi.mock("../../db.server", () => ({
  default: {
    shop: { findMany: mocks.shopFindMany },
    questionLog: {
      count: mocks.questionCount,
      findMany: mocks.questionFindMany,
    },
  },
}));

import { runWeeklyDigests } from "../digest.server";

describe("runWeeklyDigests", () => {
  const originalResend = process.env.RESEND_API_KEY;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.RESEND_API_KEY;
  });

  afterEach(() => {
    if (originalResend !== undefined) {
      process.env.RESEND_API_KEY = originalResend;
    } else {
      delete process.env.RESEND_API_KEY;
    }
    globalThis.fetch = originalFetch;
  });

  it("builds digests and deduplicates top unanswered gaps", async () => {
    mocks.shopFindMany.mockResolvedValue([
      {
        id: "shop_1",
        shopDomain: "acme.myshopify.com",
        supportEmail: "help@acme.com",
      },
    ]);
    mocks.questionCount.mockResolvedValue(42);
    mocks.questionFindMany.mockResolvedValue([
      { questionText: "Is it machine washable?" },
      { questionText: "Is it machine washable?" },
      { questionText: "Do you ship to Norway?" },
      { questionText: "What is the warranty?" },
      { questionText: "Extra gap 4" },
    ]);

    const result = await runWeeklyDigests();
    expect(result.processed).toBe(1);
    expect(result.sent).toBe(0);
    expect(result.digests[0].answeredCount).toBe(42);
    expect(result.digests[0].topGaps).toEqual([
      "Is it machine washable?",
      "Do you ship to Norway?",
      "What is the warranty?",
    ]);
    expect(result.digests[0].summaryText).toContain("answered 42 questions");
  });

  it("sends emails via Resend when RESEND_API_KEY is set", async () => {
    process.env.RESEND_API_KEY = "re_test_123";
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    mocks.shopFindMany.mockResolvedValue([
      {
        id: "shop_1",
        shopDomain: "acme.myshopify.com",
        supportEmail: "help@acme.com",
      },
      {
        id: "shop_2",
        shopDomain: "noemail.myshopify.com",
        supportEmail: null,
      },
    ]);
    mocks.questionCount.mockResolvedValue(5);
    mocks.questionFindMany.mockResolvedValue([]);

    const result = await runWeeklyDigests();
    expect(result.processed).toBe(2);
    expect(result.sent).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.resend.com/emails");
  });
});
