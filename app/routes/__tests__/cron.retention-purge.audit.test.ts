import { describe, expect, it, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  verifyInternalOrCronAuth: vi.fn().mockResolvedValue(true),
  tenantFindMany: vi.fn().mockResolvedValue([]),
  deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
  auditDeleteMany: vi.fn().mockResolvedValue({ count: 3 }),
}));

vi.mock("../../utils/internal-auth.server", () => ({
  verifyInternalOrCronAuth: mocks.verifyInternalOrCronAuth,
}));

vi.mock("../../services/deferred-billing.server", () => ({
  processDeferredSubscriptionChecks: vi.fn().mockResolvedValue({ checked: 0 }),
}));

vi.mock("../../db.server", () => ({
  default: {
    tenant: { findMany: mocks.tenantFindMany },
    authSession: { deleteMany: mocks.deleteMany },
    magicLinkToken: { deleteMany: mocks.deleteMany },
    deadLetterJob: { deleteMany: mocks.deleteMany },
    auditLog: { deleteMany: mocks.auditDeleteMany },
  },
}));

import { action } from "../cron.retention-purge";

describe("cron.retention-purge auditLog purge", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.AUDIT_LOG_RETENTION_DAYS;
  });

  it("purges old audit logs while keeping open privacy requests", async () => {
    const res = await action({
      request: new Request("https://app.test/cron/retention-purge", { method: "POST" }),
      params: {},
      context: {},
    } as never);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.purgedAuditLogs).toBe(3);
    expect(mocks.auditDeleteMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          NOT: {
            action: "CUSTOMERS_DATA_REQUEST",
            metadataJson: { contains: '"status":"PENDING"' },
          },
        }),
      }),
    );
  });
});
