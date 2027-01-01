import { afterAll, describe, expect, it } from "vitest";
import prisma from "../../db.server";
import {
  classifyObjectionIntent,
  extractAndUpdateMemory,
  getShoppingMemory,
} from "../shopping-memory.server";

describe("Phase 4: Persistent Postgres Shopping Memory & Objection Classification", () => {
  const suffix = Date.now();
  const tenantId = `tenant_mem_${suffix}`;
  const sessionToken = `sess_${suffix}`;

  afterAll(async () => {
    await prisma.shoppingSession.deleteMany({ where: { tenantId } }).catch(() => {});
  });

  it("persists size, fit, budget, and viewed products in Postgres per tenant+session", async () => {
    await extractAndUpdateMemory(
      tenantId,
      sessionToken,
      "I usually wear size L in a relaxed fit under ₹3,000",
      "prod-1",
    );
    const mem = await getShoppingMemory(tenantId, sessionToken);
    expect(mem.preferences.size).toBe("L");
    expect(mem.preferences.fitPreference).toBe("relaxed");
    expect(mem.preferences.budgetRange).toBe("under ₹3,000");
    expect(mem.viewedProductIds).toEqual(["prod-1"]);

    const otherTenantMem = await getShoppingMemory("other-tenant", sessionToken);
    expect(otherTenantMem.preferences.size).toBeUndefined();
  });

  it("classifies shopper objection intents accurately", () => {
    expect(classifyObjectionIntent("Will this shrink or is size M true to fit?")).toBe("FIT_SIZING");
    expect(classifyObjectionIntent("How many days for delivery to Mumbai?")).toBe("SHIPPING_DELIVERY");
    expect(classifyObjectionIntent("What is your return and refund policy?")).toBe("TRUST_RETURNS");
    expect(classifyObjectionIntent("Is this worth the price or any discount?")).toBe("PRICE_VALUE");
    expect(classifyObjectionIntent("Compare this vs the pro model")).toBe("PRODUCT_COMPARISON");
  });
});
