import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

describe("Order status removal", () => {
  it("does not expose get_order_status tool or getOrderStatus adapter method", () => {
    const agentSrc = fs.readFileSync(
      path.resolve(process.cwd(), "app/services/agent.server.ts"),
      "utf8",
    );
    const adapterSrc = fs.readFileSync(
      path.resolve(process.cwd(), "app/adapters/commerce.types.ts"),
      "utf8",
    );
    expect(agentSrc).not.toContain("get_order_status");
    expect(adapterSrc).not.toContain("getOrderStatus");
  });
});
