import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    tenant: {
      findUnique: vi.fn(),
      delete: vi.fn(),
    },
    shop: {
      findMany: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}));

vi.mock("../../db.server", () => ({
  default: prismaMock,
}));

import { cancelExternalSubscriptionIfAny } from "../billing.server";

describe("Blocker 5: Failed cancellations are not ignored or reported as success", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.STRIPE_SECRET_KEY = "sk_test_123";
  });

  it("returns canceled: false with error when Stripe cancel returns 500", async () => {
    prismaMock.tenant.findUnique.mockResolvedValue({
      paymentProvider: "STRIPE",
      externalSubscriptionId: "sub_123",
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => "Internal Server Error",
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await cancelExternalSubscriptionIfAny("tenant-1");

    expect(result.canceled).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2); // initial + retry
  });
});
