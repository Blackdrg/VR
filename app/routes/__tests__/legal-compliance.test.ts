import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { loader as privacyLoader } from "../privacy";
import { loader as termsLoader } from "../terms";
import { loader as cookiesLoader } from "../cookies";
import { loader as dpaLoader } from "../dpa";
import { loader as subprocessorsLoader } from "../subprocessors";
import { loader as securityLoader } from "../security";
import { loader as supportLoader } from "../support";
import { LEGAL_NAV_LINKS, PRODUCT_NAME, TERMS_VERSION } from "../../utils/legal";

function makeLoaderArgs(url: string) {
  return {
    request: new Request(url),
    params: {},
    context: {},
  } as never;
}

describe("Legal pages and compliance", () => {
  it("exposes consistent product name and terms version", () => {
    expect(PRODUCT_NAME).toBe("Gimik");
    expect(TERMS_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}-v\d+$/);
    expect(LEGAL_NAV_LINKS.map((l) => l.href)).toEqual([
      "/privacy",
      "/terms",
      "/cookies",
      "/dpa",
      "/subprocessors",
      "/security",
      "/support",
    ]);
  });

  it("loads all legal and support routes without error", async () => {
    const results = await Promise.all([
      privacyLoader(makeLoaderArgs("https://example.com/privacy")),
      termsLoader(makeLoaderArgs("https://example.com/terms")),
      cookiesLoader(makeLoaderArgs("https://example.com/cookies")),
      dpaLoader(makeLoaderArgs("https://example.com/dpa")),
      subprocessorsLoader(makeLoaderArgs("https://example.com/subprocessors")),
      securityLoader(makeLoaderArgs("https://example.com/security")),
      supportLoader(makeLoaderArgs("https://example.com/support")),
    ]);

    for (const data of results) {
      expect(data.productName).toBe("Gimik");
    }
  });

  it("links all legal pages from the landing footer and settings", () => {
    const indexSource = fs.readFileSync(
      path.resolve(process.cwd(), "app/routes/_index/route.tsx"),
      "utf8",
    );
    const settingsSource = fs.readFileSync(
      path.resolve(process.cwd(), "app/routes/app.settings.tsx"),
      "utf8",
    );

    for (const link of LEGAL_NAV_LINKS) {
      expect(indexSource).toContain(`href="${link.href}"`);
      expect(settingsSource).toContain(`href="${link.href}"`);
    }
  });

  it("requires terms acceptance in connect.tsx", () => {
    const connectSource = fs.readFileSync(
      path.resolve(process.cwd(), "app/routes/connect.tsx"),
      "utf8",
    );
    expect(connectSource).toContain('name="acceptTerms"');
    expect(connectSource).toContain("TERMS_ACCEPTED");
    expect(connectSource).toContain("TERMS_VERSION");
  });
});
