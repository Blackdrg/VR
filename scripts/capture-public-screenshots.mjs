import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.BASE_URL || "http://localhost:4174";
const OUT = path.resolve("docs/ui/public");
fs.mkdirSync(OUT, { recursive: true });

const ROUTES = [
  ["home", "/"],
  ["audit", "/audit"],
  ["login", "/login"],
  ["connect", "/connect"],
];

const VIEWPORTS = [
  { name: "375", width: 375, height: 812 },
  { name: "1280", width: 1280, height: 800 },
];

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const [slug, route] of ROUTES) {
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
console.log("Captured public screenshots in", OUT);
