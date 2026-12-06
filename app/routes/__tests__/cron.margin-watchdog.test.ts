import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  groupBy: vi.fn(),
  tenantFindMany: vi.fn(),
}));

vi.mock("../../db.server", () => ({
  default: {
    tenantUsageDaily: { groupBy: mocks.groupBy },
    tenant: { findMany: mocks.tenantFindMany },
  },
}));

import { action } from "../cron.margin-watchdog";

describe("cron.margin-watchdog", () => {
  const origSecret = process.env.CRON_SECRET;
  const origSlack = process.env.SLACK_ALERTS_WEBHOOK_URL;
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "cron_sec_123";
    process.env.SLACK_ALERTS_WEBHOOK_URL = "https://hooks.slack.test/services/1";
  });

  afterEach(() => {
    if (origSecret !== undefined) process.env.CRON_SECRET = origSecret;
    else delete process.env.CRON_SECRET;
    if (origSlack !== undefined) process.env.SLACK_ALERTS_WEBHOOK_URL = origSlack;
    else delete process.env.SLACK_ALERTS_WEBHOOK_URL;
    globalThis.fetch = origFetch;
  });

  it("flags tenants whose 30d LLM spend exceeds 25% of MRR and posts to Slack", async () => {
    mocks.groupBy.mockResolvedValue([
      {
        tenantId: "t_heavy",
        _sum: {
          inputTokens: 40_000_000, // $4.00
          outputTokens: 15_000_000, // $6.00 -> total $10.00 (>25% of $29 PRO)
          embeddingTokens: 0,
          aiCreditsUsed: 2500,
        },
      },
    ]);
    mocks.tenantFindMany.mockResolvedValue([{ id: "t_heavy", planTier: "PRO" }]);
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const req = new Request("https://app.test/cron/margin-watchdog", {
      method: "POST",
      headers: { Authorization: "Bearer cron_sec_123" },
    });
    const res = await action({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/cron/margin-watchdog",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ checked: 1, alerted: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
