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
