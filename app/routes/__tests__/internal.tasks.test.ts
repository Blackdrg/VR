import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  recordDeadLetterJob: vi.fn(),
  upsert: vi.fn(),
  invalidateProductCache: vi.fn(),
  parseProductWebhook: vi.fn(),
}));

vi.mock("../../services/tasks.server", () => ({
  recordDeadLetterJob: mocks.recordDeadLetterJob,
}));
vi.mock("../../services/cache.server", () => ({
  invalidateProductCache: mocks.invalidateProductCache,
}));
vi.mock("../../adapters/registry", () => ({
  getCommerceAdapter: () => ({
    parseProductWebhook: mocks.parseProductWebhook,
  }),
}));
vi.mock("../../db.server", () => ({
  default: {
    productContext: { upsert: mocks.upsert },
  },
}));

import { action } from "../internal.tasks.process-webhook";

describe("internal.tasks.process-webhook", () => {
  const origSecret = process.env.INTERNAL_TASK_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.INTERNAL_TASK_SECRET = "task_sec_123";
  });

  afterEach(() => {
    if (origSecret !== undefined) process.env.INTERNAL_TASK_SECRET = origSecret;
    else delete process.env.INTERNAL_TASK_SECRET;
  });

  it("rejects unauthorized requests with 401", async () => {
    const req = new Request("https://app.test/internal/tasks/process-webhook", {
      method: "POST",
      body: "{}",
    });
    const res = await action({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/internal/tasks/process-webhook",
    });
    expect(res.status).toBe(401);
  });

  it("writes permanent 4xx payload errors to DeadLetterJob and returns 200", async () => {
    const req = new Request("https://app.test/internal/tasks/process-webhook", {
      method: "POST",
      headers: {
        "x-internal-task-secret": "task_sec_123",
        "x-cloudtasks-taskname": "task_bad_1",
      },
      body: JSON.stringify({ platform: "WOOCOMMERCE" }),
    });
    const res = await action({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/internal/tasks/process-webhook",
    });
    expect(res.status).toBe(200);
    expect(mocks.recordDeadLetterJob).toHaveBeenCalledWith(
      expect.objectContaining({ taskName: "task_bad_1" }),
    );
  });

  it("returns 503 on transient DB failure and captures DLQ on final retry", async () => {
    mocks.parseProductWebhook.mockReturnValue({
      externalProductId: "99",
      title: "Boot",
      descriptionText: "Leather",
      variants: [],
      tags: null,
    });
    mocks.upsert.mockRejectedValue(new Error("DB timeout"));

    const transientReq = new Request(
      "https://app.test/internal/tasks/process-webhook",
      {
        method: "POST",
        headers: {
          "x-internal-task-secret": "task_sec_123",
          "x-cloudtasks-taskname": "task_retry_1",
          "x-cloudtasks-taskretrycount": "1",
        },
        body: JSON.stringify({
          platform: "WOOCOMMERCE",
          shopId: "s1",
          body: { id: 99 },
        }),
      },
    );
    const r1 = await action({
      request: transientReq,
      params: {},
      context: {},
      url: new URL(transientReq.url),
      pattern: "/internal/tasks/process-webhook",
    });
    expect(r1.status).toBe(503);
    expect(mocks.recordDeadLetterJob).not.toHaveBeenCalled();

    const finalReq = new Request(
      "https://app.test/internal/tasks/process-webhook",
      {
        method: "POST",
        headers: {
          "x-internal-task-secret": "task_sec_123",
          "x-cloudtasks-taskname": "task_retry_1",
          "x-cloudtasks-taskretrycount": "7",
        },
        body: JSON.stringify({
          platform: "WOOCOMMERCE",
          shopId: "s1",
          body: { id: 99 },
        }),
      },
    );
    const r2 = await action({
      request: finalReq,
      params: {},
      context: {},
      url: new URL(finalReq.url),
      pattern: "/internal/tasks/process-webhook",
    });
    expect(r2.status).toBe(200);
    expect(mocks.recordDeadLetterJob).toHaveBeenCalledTimes(1);
  });
});
