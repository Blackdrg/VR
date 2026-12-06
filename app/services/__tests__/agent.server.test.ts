import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  conversationCreate: vi.fn(),
  conversationMessageCreate: vi.fn(),
}));

vi.mock("../../db.server", () => ({
  default: {
    conversation: {
      findFirst: vi.fn(),
      create: mocks.conversationCreate,
    },
    conversationMessage: {
      create: mocks.conversationMessageCreate,
    },
  },
}));

import { runAgentTurn } from "../agent.server";

describe("runAgentTurn", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.GEMINI_API_KEY;
    mocks.conversationCreate.mockResolvedValue({
      id: "conv_1",
      messages: [],
    });
    mocks.conversationMessageCreate.mockResolvedValue({ id: "msg_1" });
  });

  it("creates conversation and returns fallback when GEMINI_API_KEY is missing", async () => {
    const result = await runAgentTurn({
      tenantId: "t1",
      shopId: "s1",
      platform: "SHOPIFY",
      adapterContext: {
        storeUrl: "https://demo.myshopify.com",
        externalStoreId: "demo.myshopify.com",
      },
      message: "Do you have waterproof boots under 5000?",
      supportEmail: "help@demo.com",
    });

    expect(result.conversationId).toBe("conv_1");
    expect(result.reply).toContain("help@demo.com");
    expect(mocks.conversationMessageCreate).toHaveBeenCalledTimes(2);
  });
});
