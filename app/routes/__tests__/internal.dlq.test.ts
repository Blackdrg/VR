import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  verifyInternalOrCronAuth: vi.fn(),
  findMany: vi.fn(),
  update: vi.fn(),
}));

vi.mock("../../utils/internal-auth.server", () => ({
  verifyInternalOrCronAuth: mocks.verifyInternalOrCronAuth,
}));

vi.mock("../../db.server", () => ({
  default: {
    deadLetterJob: {
      findMany: mocks.findMany,
      update: mocks.update,
    },
  },
}));

import { action } from "../internal.dlq";

describe("internal.dlq replay guard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyInternalOrCronAuth.mockResolvedValue(true);
  });

  it("does not mark unsupported DLQ payloads as resolved", async () => {
    mocks.findMany.mockResolvedValue([
      {
        id: "dlq_1",
        payload: { foo: "bar" },
      },
    ]);

    const req = new Request("https://app.test/internal/dlq", {
      method: "POST",
      body: JSON.stringify({ id: "dlq_1" }),
    });
    const res = await action({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/internal/dlq",
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.replayed[0]).toMatchObject({ id: "dlq_1", ok: false });
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
