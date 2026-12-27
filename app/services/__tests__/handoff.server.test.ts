import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  helpdeskFindUnique: vi.fn(),
  conversationFindUnique: vi.fn(),
  conversationUpdate: vi.fn(),
  decryptCredentials: vi.fn(),
}));

vi.mock("../../db.server", () => ({
  default: {
    helpdeskConnection: { findUnique: mocks.helpdeskFindUnique },
    conversation: {
      findUnique: mocks.conversationFindUnique,
      update: mocks.conversationUpdate,
    },
  },
}));
vi.mock("../../utils/crypto.server", () => ({
  decryptCredentials: mocks.decryptCredentials,
}));
vi.mock("../pdp-auditor.server", () => ({
  safeFetchPublicUrl: (
    url: URL,
    headers: Record<string, string>,
    _timeoutMs?: number,
    options?: { method?: string; body?: string },
  ) =>
    globalThis.fetch(url.toString(), {
      method: options?.method || "GET",
      headers,
      ...(options?.body !== undefined ? { body: options.body } : {}),
    }),
}));

import { escalateConversation } from "../handoff.server";

describe("handoff.server escalateConversation", () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.conversationFindUnique.mockResolvedValue({
      id: "conv_1",
      messages: [
        {
          role: "USER",
          content: "My package is damaged",
          createdAt: new Date("2026-12-06T10:00:00Z"),
        },
      ],
    });
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
  });

  it("returns NO_HELPDESK_CONFIGURED when tenant has no helpdesk connection", async () => {
    mocks.helpdeskFindUnique.mockResolvedValue(null);
    const res = await escalateConversation({
      tenantId: "t1",
      conversationId: "conv_1",
      shopperEmail: "buyer@example.com",
      reason: "Damaged item",
    });
    expect(res).toEqual({ escalated: false, reason: "NO_HELPDESK_CONFIGURED" });
  });

  it("creates a Zendesk ticket with transcript and marks conversation HANDED_OFF", async () => {
    mocks.helpdeskFindUnique.mockResolvedValue({
      provider: "ZENDESK",
      baseUrl: "https://acme.zendesk.com",
      encryptedCredentials: "enc",
    });
    mocks.decryptCredentials.mockReturnValue({
      email: "agent@acme.com",
      apiKey: "zd_token_123",
    });
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ticket: { id: 4092 } }),
    }) as unknown as typeof fetch;

    const res = await escalateConversation({
      tenantId: "t1",
      conversationId: "conv_1",
      shopperEmail: "buyer@example.com",
      reason: "Damaged item",
    });
    expect(res).toEqual({ escalated: true, externalTicketId: "4092" });
    expect(mocks.conversationUpdate).toHaveBeenCalledWith({
      where: { id: "conv_1" },
      data: { status: "HANDED_OFF", externalTicketId: "4092" },
    });
  });

  it("creates a Gorgias ticket cleanly", async () => {
    mocks.helpdeskFindUnique.mockResolvedValue({
      provider: "GORGIAS",
      baseUrl: "https://acme.gorgias.com",
      encryptedCredentials: "enc",
    });
    mocks.decryptCredentials.mockReturnValue({
      email: "agent@acme.com",
      apiKey: "g_key_123",
    });
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 881 }),
    }) as unknown as typeof fetch;

    const res = await escalateConversation({
      tenantId: "t1",
      conversationId: "conv_1",
      shopperEmail: "buyer@example.com",
      reason: "Need refund",
    });
    expect(res).toEqual({ escalated: true, externalTicketId: "881" });
  });
});
