import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://localhost:4174";
const OUT = path.resolve("docs/ui/phase-0");
fs.mkdirSync(OUT, { recursive: true });

const PUBLIC_ROUTES = [
  ["landing", "/"],
  ["login", "/login"],
  ["connect", "/connect"],
];

const APP_ROUTES = [
  ["app-home", "/app"],
  ["app-inbox", "/app/inbox"],
  ["app-insights", "/app/insights"],
  ["app-settings", "/app/settings"],
  ["app-channels", "/app/channels"],
  ["app-knowledge", "/app/knowledge"],
  ["app-ai", "/app/ai"],
];

const VIEWPORTS = [
  { name: "375", width: 375, height: 812 },
  { name: "1280", width: 1280, height: 800 },
];

const browser = await chromium.launch();
try {
  const context = await browser.newContext();
  const page = await context.newPage();

  for (const [slug, route] of PUBLIC_ROUTES) {
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(`${BASE}${route}`, { waitUntil: "networkidle" });
      await page.screenshot({
        path: path.join(OUT, `${slug}-${vp.name}.png`),
        fullPage: true,
      });
    }
  }

  // Authenticate via dev-only login
  await page.goto(`${BASE}/auth/dev-login`, { waitUntil: "networkidle" });

  for (const [slug, route] of APP_ROUTES) {
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(`${BASE}${route}`, { waitUntil: "networkidle" });
      await page.screenshot({
        path: path.join(OUT, `${slug}-${vp.name}.png`),
        fullPage: true,
      });
    }
  }
} finally {
  await browser.close();
}

console.log("Captured Phase 0 screenshots in", OUT);
