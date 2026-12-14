import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  update: vi.fn(),
  executeRaw: vi.fn(),
}));

vi.mock("../../db.server", () => ({
  default: {
    tenant: {
      findUnique: mocks.findUnique,
      update: mocks.update,
    },
    $executeRaw: mocks.executeRaw,
  },
}));

import { resolveExecutionMode } from "../quota.server";

describe("quota.server resolveExecutionMode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns DISABLED when subscriptionStatus is CANCELED", async () => {
    mocks.findUnique.mockResolvedValue({
      id: "t1",
      subscriptionStatus: "CANCELED",
      monthlyQuestionsUsed: 0,
      monthlyQuestionCap: 50,
      billingCycleStart: new Date(),
      overageEnabled: false,
    });
    expect(await resolveExecutionMode("t1", 1)).toEqual({
      mode: "DISABLED",
      reason: "CANCELED",
    });
  });

  it("returns DISABLED when subscriptionStatus is PAUSED or legacy planTier is FREE", async () => {
    mocks.findUnique.mockResolvedValueOnce({
      id: "t1",
      planTier: "PRO",
      subscriptionStatus: "PAUSED",
      monthlyQuestionsUsed: 0,
      monthlyQuestionCap: 0,
      billingCycleStart: new Date(),
      overageEnabled: false,
    });
    expect(await resolveExecutionMode("t1", 1)).toEqual({
      mode: "DISABLED",
      reason: "PAUSED",
    });

    mocks.findUnique.mockResolvedValueOnce({
      id: "t1",
      planTier: "FREE",
      subscriptionStatus: "ACTIVE",
      monthlyQuestionsUsed: 0,
      monthlyQuestionCap: 50,
      billingCycleStart: new Date(),
      overageEnabled: false,
    });
    expect(await resolveExecutionMode("t1", 1)).toEqual({
      mode: "DISABLED",
      reason: "PAUSED",
    });
  });

  it("returns CACHE_ONLY when subscriptionStatus is CACHE_ONLY", async () => {
    mocks.findUnique.mockResolvedValue({
      id: "t1",
      subscriptionStatus: "CACHE_ONLY",
      monthlyQuestionsUsed: 10,
      monthlyQuestionCap: 3000,
      billingCycleStart: new Date(),
      overageEnabled: false,
    });
    expect(await resolveExecutionMode("t1", 1)).toEqual({
      mode: "CACHE_ONLY",
      reason: "BILLING_HALTED",
    });
  });

  it("reserves credits atomically when under cap and returns CACHE_ONLY when atomic update returns 0", async () => {
    mocks.findUnique.mockResolvedValue({
      id: "t1",
      subscriptionStatus: "ACTIVE",
      monthlyQuestionsUsed: 2998,
      monthlyQuestionCap: 3000,
      billingCycleStart: new Date(),
      overageEnabled: false,
    });

    mocks.executeRaw.mockResolvedValueOnce(1);
    expect(await resolveExecutionMode("t1", 2)).toEqual({
      mode: "FULL_AI",
      remaining: 0,
    });

    mocks.executeRaw.mockResolvedValueOnce(0);
    expect(await resolveExecutionMode("t1", 2)).toEqual({
      mode: "CACHE_ONLY",
      reason: "QUOTA_EXCEEDED",
    });
  });
});
