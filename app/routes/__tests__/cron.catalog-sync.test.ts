import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  update: vi.fn(),
  syncCatalog: vi.fn(),
}));

vi.mock("../../db.server", () => ({
  default: {
    storeConnection: {
      findMany: mocks.findMany,
      update: mocks.update,
    },
  },
}));

vi.mock("../../adapters/registry", () => ({
  getCommerceAdapter: () => ({
    syncCatalog: mocks.syncCatalog,
  }),
}));

vi.mock("../../utils/crypto.server", () => ({
  decryptCredentials: vi.fn().mockReturnValue({}),
}));

import { action } from "../cron.catalog-sync";

describe("cron.catalog-sync pagination", () => {
  const origSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "test-cron-secret";
    mocks.syncCatalog.mockResolvedValue({ syncedCount: 3 });
    mocks.update.mockResolvedValue({});
  });

  afterEach(() => {
    if (origSecret !== undefined) process.env.CRON_SECRET = origSecret;
    else delete process.env.CRON_SECRET;
  });

  it("paginates with cursor across >100 store connections without skipping any", async () => {
    const batch1 = Array.from({ length: 100 }, (_, i) => ({
      id: `conn-${String(i + 1).padStart(3, "0")}`,
      platform: "WOOCOMMERCE",
      storeUrl: `https://store${i + 1}.example.com`,
      externalStoreId: `ext-${i + 1}`,
      credentialsEnc: "enc",
    }));
    const batch2 = Array.from({ length: 25 }, (_, i) => ({
      id: `conn-${String(i + 101).padStart(3, "0")}`,
      platform: "BIGCOMMERCE",
      storeUrl: `https://store${i + 101}.example.com`,
      externalStoreId: `ext-${i + 101}`,
      credentialsEnc: "enc",
    }));

    mocks.findMany
      .mockResolvedValueOnce(batch1)
      .mockResolvedValueOnce(batch2);

    const req = new Request("https://app.example.com/cron/catalog-sync", {
      method: "POST",
      headers: { Authorization: "Bearer test-cron-secret" },
    });

    const res = await action({
      request: req,
      params: {},
      context: {},
      url: new URL(req.url),
      pattern: "/cron/catalog-sync",
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; processed: number };
    expect(body.ok).toBe(true);
    expect(body.processed).toBe(125);
    expect(mocks.findMany).toHaveBeenCalledTimes(2);
    expect(mocks.findMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        take: 100,
        skip: 1,
        cursor: { id: "conn-100" },
      }),
    );
    expect(mocks.syncCatalog).toHaveBeenCalledTimes(125);
  });
});
