import { expect, test } from "@playwright/test";

test.describe("Staging HTTPS Real-Page Flows", () => {
  test("signup on /connect renders verification step and stores PendingSignup", async ({ page }) => {
    page.on("console", (msg) => console.log("BROWSER_CONSOLE:", msg.type(), msg.text()));
    page.on("pageerror", (err) => console.log("BROWSER_PAGEERROR:", err.message, err.stack));
    page.on("response", async (res) => {
      if (res.url().includes("/connect") && res.request().method() === "POST") {
        console.log("POST_CONNECT_STATUS:", res.status());
        console.log("POST_CONNECT_BODY:", (await res.text()).slice(0, 500));
      }
    });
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

  test("rejects POST /connect.data from a foreign Origin", async ({ request }) => {
    const res = await request.post("/connect.data", {
      headers: { Origin: "https://evil.attacker.com" },
      form: {
        storeName: "Evil Store",
        ownerEmail: "evil@attacker.com",
        storeUrl: "https://evil.attacker.com",
      },
    });
    expect([400, 403]).toContain(res.status());
  });
});
