import { expect, test } from "@playwright/test";

test.describe("Public Landing Page", () => {
  test("renders Pro/Growth plans with zero Free tier and updates ROI calculator", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(
      page.getByRole("heading", {
        name: /Plug the conversion leak right below your Add to Cart button/i,
      }),
    ).toBeVisible();

    await expect(page.locator("#compare")).toBeVisible();
    await expect(page.getByLabel(/Product URL to audit/i)).toBeVisible();

    await expect(page.getByText("$29 / month")).toBeVisible();
    await expect(page.getByText("$49 / month")).toBeVisible();
    await expect(page.getByText("$0 / month")).toHaveCount(0);

    const slider = page.getByLabel(/Monthly PDP Visitors/i);
    await slider.fill("100000");
    await slider.dispatchEvent("change");

    await expect(page.locator("#roi")).toContainText("2,520");
  });
});


  test("mobile menu toggles at 375px and no horizontal overflow on /, /audit, /login, /connect", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });

    await page.goto("/");
    const menuBtn = page.getByRole("button", { name: "Menu" });
    await expect(menuBtn).toBeVisible();
    await menuBtn.click();
    await expect(page.getByRole("button", { name: "Close" })).toBeVisible();

    for (const route of ["/", "/audit", "/login", "/connect"]) {
      await page.goto(route);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow, `Horizontal overflow on ${route}`).toBe(false);
    }
  });
