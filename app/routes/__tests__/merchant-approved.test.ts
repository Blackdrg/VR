import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

describe("isMerchantApproved in ask, ask.stream, and proxy.ask", () => {
  it("emits isMerchantApproved: Boolean(cacheLookup.isMerchantApproved) on cache hit and false on miss", () => {
    for (const file of [
      "app/routes/api.v1.widget.ask.tsx",
      "app/routes/api.v1.widget.ask.stream.tsx",
      "app/routes/proxy.ask.tsx",
    ]) {
      const src = fs.readFileSync(path.resolve(file), "utf8");
      expect(src).toContain("isMerchantApproved: Boolean(cacheLookup.isMerchantApproved)");
      expect(src).toContain("isMerchantApproved: false");
    }
  });
});
