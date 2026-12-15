import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveAdminContext: vi.fn(),
  tenantMemberFindFirst: vi.fn(),
  tenantMemberCount: vi.fn(),
  tenantMemberDelete: vi.fn(),
  recordAuditLog: vi.fn(),
}));

vi.mock("../../utils/admin-session.server", () => ({
  resolveAdminContext: mocks.resolveAdminContext,
  assertRole: (ctx: { role: string }, allowed: readonly string[]) => {
    if (!allowed.includes(ctx.role)) {
      throw new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 });
    }
  },
}));

vi.mock("../../utils/audit.server", () => ({
  recordAuditLog: mocks.recordAuditLog,
}));

vi.mock("../../db.server", () => ({
  default: {
    tenantMember: {
      findFirst: mocks.tenantMemberFindFirst,
      count: mocks.tenantMemberCount,
      delete: mocks.tenantMemberDelete,
    },
  },
}));

import { loader as billingRedirect } from "../app.billing";
import { loader as customizeRedirect } from "../app.customize";
import { loader as questionsRedirect } from "../app.questions";
import { loader as sandboxRedirect } from "../app.sandbox";
import { action as settingsAction } from "../app.settings";

describe("Admin guards and backward-compatible redirects", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("prevents self-removal and last-admin removal in app.settings.tsx", async () => {
    mocks.resolveAdminContext.mockResolvedValue({
      platform: "STANDALONE",
      role: "OWNER",
      userId: "user_1",
      tenantId: "t_1",
      shop: { id: "s_1" },
      admin: null,
      shopDomain: "demo.local",
    });

    // Self-removal blocked
    mocks.tenantMemberFindFirst.mockResolvedValue({
      id: "mem_1",
      tenantId: "t_1",
      userId: "user_1",
      role: "OWNER",
    });
    const fdSelf = new FormData();
    fdSelf.set("intent", "removeMember");
    fdSelf.set("memberId", "mem_1");
    const selfRes = (await settingsAction({
      request: new Request("https://app.test/app/settings", { method: "POST", body: fdSelf }),
      params: {},
      context: {},
    } as never)) as { ok: boolean; message: string };
    expect(selfRes.ok).toBe(false);
    expect(selfRes.message).toContain("yourself");
    expect(mocks.tenantMemberDelete).not.toHaveBeenCalled();

    // Last admin removal blocked
    mocks.tenantMemberFindFirst.mockResolvedValue({
      id: "mem_2",
      tenantId: "t_1",
      userId: "user_2",
      role: "ADMIN",
    });
    mocks.tenantMemberCount.mockResolvedValue(1);
    const fdLast = new FormData();
    fdLast.set("intent", "removeMember");
    fdLast.set("memberId", "mem_2");
    const lastRes = (await settingsAction({
      request: new Request("https://app.test/app/settings", { method: "POST", body: fdLast }),
      params: {},
      context: {},
    } as never)) as { ok: boolean; message: string };
    expect(lastRes.ok).toBe(false);
    expect(lastRes.message).toContain("At least one");
    expect(mocks.tenantMemberDelete).not.toHaveBeenCalled();
  });

  it("preserves Shopify query params across legacy route redirects", async () => {
    const qs = "?shop=demo.myshopify.com&host=abc&embedded=1";

    const qRes = (await questionsRedirect({
      request: new Request(`https://app.test/app/questions${qs}`),
      params: {},
      context: {},
    } as never)) as Response;
    expect(qRes.headers.get("Location")).toBe(`/app/inbox${qs}`);

    const cRes = (await customizeRedirect({
      request: new Request(`https://app.test/app/customize${qs}`),
      params: {},
      context: {},
    } as never)) as Response;
    expect(cRes.headers.get("Location")).toBe(`/app/channels${qs}`);

    const bRes = (await billingRedirect({
      request: new Request(`https://app.test/app/billing${qs}`),
      params: {},
      context: {},
    } as never)) as Response;
    expect(bRes.headers.get("Location")).toBe(`/app/settings${qs}`);

    const sRes = (await sandboxRedirect({
      request: new Request(`https://app.test/app/sandbox${qs}`),
      params: {},
      context: {},
    } as never)) as Response;
    expect(sRes.headers.get("Location")).toContain("shop=demo.myshopify.com");
    expect(sRes.headers.get("Location")).toContain("/app/ai");
  });
});
