import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  verifyInternalOrCronAuth: vi.fn(),
  shopFindMany: vi.fn(),
  enqueueCloudTask: vi.fn(),
  isCloudTasksConfigured: vi.fn(),
  purgeExpiredCache: vi.fn(),
}));

vi.mock("../../utils/internal-auth.server", () => ({
  verifyInternalOrCronAuth: mocks.verifyInternalOrCronAuth,
}));
vi.mock("../../db.server", () => ({
  default: {
    shop: { findMany: mocks.shopFindMany },
  },
}));
vi.mock("../../services/tasks.server", () => ({
  enqueueCloudTask: mocks.enqueueCloudTask,
  isCloudTasksConfigured: mocks.isCloudTasksConfigured,
}));
vi.mock("../../services/digest.server", () => ({
  runWeeklyDigests: vi.fn(),
}));
vi.mock("../../services/objection-intelligence.server", () => ({
  buildObjectionReport: vi.fn(),
}));
vi.mock("../../services/cache.server", () => ({
  purgeExpiredCache: mocks.purgeExpiredCache,
}));

import { action as objectionCron } from "../cron.objection-digest";
import { action as weeklyCron } from "../cron.weekly-digest";

describe("cron Cloud Tasks fan-out", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyInternalOrCronAuth.mockResolvedValue(true);
    mocks.isCloudTasksConfigured.mockReturnValue(true);
    mocks.enqueueCloudTask.mockResolvedValue({ queued: true, mode: "cloud_tasks" });
    mocks.purgeExpiredCache.mockResolvedValue({ count: 3 });
  });

  it("fans out per-shop weekly_digest and objection_digest tasks across paginated shops", async () => {
    mocks.shopFindMany.mockResolvedValueOnce([{ id: "s1" }, { id: "s2" }]);

    const wRes = await weeklyCron({
      request: new Request("https://app.test/cron/weekly-digest", { method: "POST" }),
      params: {},
      context: {},
      url: new URL("https://app.test/cron/weekly-digest"),
      pattern: "/cron/weekly-digest",
    });
    expect(wRes.status).toBe(200);
    expect(await wRes.json()).toEqual({ ok: true, mode: "fan_out", enqueued: 2 });
    expect(mocks.enqueueCloudTask).toHaveBeenCalledTimes(2);

    mocks.shopFindMany.mockResolvedValueOnce([{ id: "s1" }]);
    const oRes = await objectionCron({
      request: new Request("https://app.test/cron/objection-digest", { method: "POST" }),
      params: {},
      context: {},
      url: new URL("https://app.test/cron/objection-digest"),
      pattern: "/cron/objection-digest",
    });
    expect(oRes.status).toBe(200);
    expect(await oRes.json()).toEqual({
      ok: true,
      mode: "fan_out",
      enqueued: 1,
      purgedExpiredCacheCount: 3,
    });
  });
});
