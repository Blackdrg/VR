import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const OUT_DIR = path.join(process.cwd(), "docs", "ui", "after");

const PUBLIC_PAGES = [
  { name: "landing", path: "/" },
  { name: "audit", path: "/audit" },
  { name: "login", path: "/login" },
  { name: "connect", path: "/connect" },
];

const APP_PAGES = [
  { name: "app-overview", path: "/app" },
  { name: "app-inbox", path: "/app/inbox" },
  { name: "app-knowledge", path: "/app/knowledge" },
  { name: "app-ai", path: "/app/ai" },
  { name: "app-insights", path: "/app/insights" },
  { name: "app-channels", path: "/app/channels" },
  { name: "app-billing", path: "/app/billing" },
  { name: "app-settings", path: "/app/settings" },
];

test.describe("Phase 4: UI/UX Screenshots, Titles, and 375px Overflow", () => {
  test.beforeAll(() => {
    fs.mkdirSync(OUT_DIR, { recursive: true });
  });

  for (const vp of [
    { label: "375", width: 375, height: 812 },
    { label: "1366", width: 1366, height: 768 },
  ]) {
    test(`captures public pages at ${vp.label}px`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const p of PUBLIC_PAGES) {
        await page.goto(p.path, { waitUntil: "domcontentloaded" });
        const title = await page.title();
        expect(title.trim().length, `Empty title on ${p.path}`).toBeGreaterThan(0);
        if (vp.width === 375) {
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
          expect(overflow, `Horizontal overflow on ${p.path} at 375px`).toBe(false);
        }
        await page.screenshot({ path: path.join(OUT_DIR, `${p.name}-${vp.label}.png`), fullPage: false });
      }
    });

    test(`captures app pages at ${vp.label}px`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const loginRes = await page.goto("/auth/dev-login");
      expect(loginRes?.ok()).toBe(true);
      for (const p of APP_PAGES) {
        await page.goto(p.path, { waitUntil: "domcontentloaded" });
        const title = await page.title();
        expect(title.trim().length, `Empty title on ${p.path}`).toBeGreaterThan(0);
        if (vp.width === 375) {
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
          expect(overflow, `Horizontal overflow on ${p.path} at 375px`).toBe(false);
        }
        await page.screenshot({ path: path.join(OUT_DIR, `${p.name}-${vp.label}.png`), fullPage: false });
      }
    });
  }
});
