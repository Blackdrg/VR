import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("Form intent audit across app routes", () => {
  it("every submitted intent in app.*.tsx has a matching handler in action", () => {
    const routesDir = path.join(process.cwd(), "app", "routes");
    const files = fs
      .readdirSync(routesDir)
      .filter((f) => f.startsWith("app.") && f.endsWith(".tsx"));

    const mismatches: string[] = [];
    for (const file of files) {
      const content = fs.readFileSync(path.join(routesDir, file), "utf8");
      const submitted = new Set<string>();
      for (const m of content.matchAll(/intent:\s*["']([^"']+)["']/g)) {
        submitted.add(m[1]);
      }
      for (const m of content.matchAll(/name=["']intent["']\s+value=["']([^"']+)["']/g)) {
        submitted.add(m[1]);
      }
      for (const intent of submitted) {
        const handled =
          content.includes(`intent === "${intent}"`) ||
          content.includes(`intent === '${intent}'`) ||
          content.includes(`get("intent") === "${intent}"`) ||
          content.includes(`case "${intent}"`);
        if (!handled) {
          mismatches.push(`${file}: unhandled intent "${intent}"`);
        }
      }
    }

    expect(mismatches).toEqual([]);
  });
});
