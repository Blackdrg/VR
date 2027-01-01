import { expect, test } from "@playwright/test";

test.describe("Knowledge Policy Form Persistence", () => {
  test("saves shipping and return policies and persists after reload", async ({ page }) => {
    const loginRes = await page.goto("/auth/dev-login");
    expect(loginRes?.ok()).toBe(true);
    await page.goto("/app/knowledge");

    const shippingBox = page.locator('textarea[name="shippingPolicy"]');
    const refundBox = page.locator('textarea[name="refundPolicy"]');
    await expect(shippingBox).toBeVisible();
    await expect(refundBox).toBeVisible();

    const shippingText = "Free shipping over $50; ships within 2 business days.";
    const refundText = "30-day hassle-free returns for unused items.";

    await shippingBox.fill(shippingText);
    await refundBox.fill(refundText);
    await page.getByRole("button", { name: "Save Policies" }).click();

    await page.waitForLoadState("networkidle");
    await page.reload();

    await expect(page.locator('textarea[name="shippingPolicy"]')).toHaveValue(shippingText);
    await expect(page.locator('textarea[name="refundPolicy"]')).toHaveValue(refundText);
  });
});
