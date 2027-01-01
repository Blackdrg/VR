import { expect, test } from "@playwright/test";

test.describe("Phase 2: Dynamic Page Titles & Keyboard Focus", () => {
  test("renders distinct descriptive <title> tags across dashboard routes", async ({ page }) => {
    const loginRes = await page.goto("/auth/dev-login");
    expect(loginRes?.ok()).toBe(true);

    const expectedTitles: Array<[string, RegExp]> = [
      ["/app", /Overview — Gimik AI/],
      ["/app/inbox", /Inbox — Gimik AI/],
      ["/app/insights", /Insights — Gimik AI/],
      ["/app/channels", /Channels — Gimik AI/],
      ["/app/settings", /Settings & Billing — Gimik AI/],
      ["/app/ai", /AI Studio — Gimik AI/],
    ];

    for (const [route, pattern] of expectedTitles) {
      await page.goto(route);
      await expect(page).toHaveTitle(pattern);
    }
  });

  test("keyboard Tab on /app/insights focuses interactive element with visible outline", async ({ page }) => {
    const loginRes = await page.goto("/auth/dev-login");
    expect(loginRes?.ok()).toBe(true);

    await page.goto("/app/insights");
    await page.keyboard.press("Tab");

    const focusStyle = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const cs = window.getComputedStyle(el);
      return {
        tag: el.tagName,
        outlineStyle: cs.outlineStyle,
        outlineWidth: cs.outlineWidth,
      };
    });

    expect(focusStyle).not.toBeNull();
    expect(focusStyle?.outlineStyle).not.toBe("none");
    expect(focusStyle?.outlineWidth).not.toBe("0px");
  });

  test("legal pages (/terms, /privacy) and /app/channels render cleanly", async ({ page }) => {
    for (const route of ["/terms", "/privacy"]) {
      const res = await page.goto(route);
      expect(res?.ok()).toBe(true);
      await expect(page.locator("body")).toContainText("Gimik");
    }

    const loginRes = await page.goto("/auth/dev-login");
    expect(loginRes?.ok()).toBe(true);
    await page.goto("/app/channels");
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator("body")).toContainText("Coming Soon");
  });

  test("mobile 375x812 viewport renders /app/inbox without horizontal overflow", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const loginRes = await page.goto("/auth/dev-login");
    expect(loginRes?.ok()).toBe(true);
    await page.goto("/app/inbox");
    await expect(page.locator("h1")).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
  });
});
