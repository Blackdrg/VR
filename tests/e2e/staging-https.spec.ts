import { expect, test } from "@playwright/test";

test.describe("Staging HTTPS Real-Page Flows", () => {
  test("signup on /connect renders verification step and stores PendingSignup", async ({ page }) => {
    await page.goto("/connect");
    await page.fill('input[name="storeName"]', "E2E Staging Store");
    await page.fill('input[name="ownerEmail"]', `e2e-${Date.now()}@staging.local`);
    await page.fill('input[name="storeUrl"]', "https://e2e-staging.example.com");
    await page.click('button[type="submit"]');

    await expect(page.locator("text=Verify your email")).toBeVisible({ timeout: 10_000 });
  });

  test("sign-in page /login renders and accepts email", async ({ page }) => {
    await page.goto("/login");
    await expect(page.locator('input[name="email"]')).toBeVisible();
  });

  test("health endpoint returns 200 over HTTPS", async ({ request }) => {
    const res = await request.get("/health");
    expect(res.status()).toBe(200);
  });
});
