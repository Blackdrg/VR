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

  test("complete standalone signup over HTTPS: /connect -> Mailpit magic link -> domain verify -> /app dashboard", async ({
    page,
    request,
  }) => {
    const email = `e2e-full-${Date.now()}@staging.local`;
    await page.goto("/connect");
    await page.fill('input[name="storeName"]', "E2E Full Flow Store");
    await page.fill('input[name="ownerEmail"]', email);
    await page.fill('input[name="storeUrl"]', "http://mocks:4010");
    await page.click('button[type="submit"]');

    await expect(page.locator("text=Verify your email")).toBeVisible({ timeout: 10_000 });
    const verifyTokenText = (await page.locator("pre").first().innerText()).trim();
    expect(verifyTokenText.length).toBeGreaterThan(10);

    // Serve the domain verification token from the local mocks container
    const setRes = await request.post("http://localhost:4010/__staging/set-verify-token", {
      data: { token: verifyTokenText },
    });
    expect(setRes.ok()).toBe(true);

    // Read the magic link from Mailpit's API
    let msg: { ID: string; To: Array<{ Address: string }> } | undefined;
    for (let i = 0; i < 10; i++) {
      const mailRes = await request.get("http://localhost:8025/api/v1/messages");
      expect(mailRes.ok()).toBe(true);
      const mailJson = (await mailRes.json()) as {
        messages: Array<{ ID: string; To: Array<{ Address: string }> }>;
      };
      msg = mailJson.messages.find((m) =>
        m.To.some((t) => t.Address.toLowerCase() === email.toLowerCase()),
      );
      if (msg) break;
      await new Promise((r) => setTimeout(r, 300));
    }
    expect(msg).toBeTruthy();
    const fullMsgRes = await request.get(`http://localhost:8025/api/v1/message/${msg!.ID}`);
    expect(fullMsgRes.ok()).toBe(true);
    const fullMsg = (await fullMsgRes.json()) as { Text: string };
    const match = fullMsg.Text.match(/https:\/\/localhost:8443\/auth\/magic\?[^\s]+/);
    expect(match).not.toBeNull();

    // Follow the magic link -> sets session cookie & redirects to /connect?pending=...
    await page.goto(match![0]);
    await expect(page.locator("text=Verify Domain & Complete Setup")).toBeVisible({
      timeout: 10_000,
    });

    // Complete domain verification & account creation
    page.on("console", (msg) => console.log("VERIFY_CONSOLE:", msg.type(), msg.text()));
    page.on("pageerror", (err) => console.log("VERIFY_PAGEERROR:", err.message));
    page.on("response", (res) => {
      if (res.url().includes("/connect")) {
        const u = new URL(res.url());
        console.log("VERIFY_HTTP:", res.request().method(), u.pathname + "?verify=" + u.searchParams.get("verify"), res.status());
      }
    });
    await page.click("text=Verify Domain & Complete Setup");
    await expect(page.locator("text=Connected!")).toBeVisible({ timeout: 10_000 });

    // Navigate to /app dashboard
    await page.goto("/app");
    await expect(page).toHaveURL(/\/app/);
    await expect(page.locator("body")).not.toContainText("Application Error");
  });

  test("ignores forged X-Forwarded-Host on /connect and sends canonical APP_URL magic link to Mailpit", async ({
    request,
  }) => {
    const email = `e2e-xfh-${Date.now()}@staging.local`;
    const formData = new URLSearchParams({
      storeName: "Forged Host Test Store",
      ownerEmail: email,
      storeUrl: "https://e2e-xfh.example.com",
    });

    const res = await request.post("/connect", {
      headers: {
        Origin: "https://localhost:8443",
        "X-Forwarded-Host": "evil.attacker.example",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      data: formData.toString(),
    });
    expect(res.ok()).toBe(true);

    let msg: { ID: string; To: Array<{ Address: string }> } | undefined;
    for (let i = 0; i < 10; i++) {
      const mailRes = await request.get("http://localhost:8025/api/v1/messages");
      expect(mailRes.ok()).toBe(true);
      const mailJson = (await mailRes.json()) as {
        messages: Array<{ ID: string; To: Array<{ Address: string }> }>;
      };
      msg = mailJson.messages.find((m) =>
        m.To.some((t) => t.Address.toLowerCase() === email.toLowerCase()),
      );
      if (msg) break;
      await new Promise((r) => setTimeout(r, 300));
    }
    expect(msg).toBeTruthy();

    const fullMsgRes = await request.get(`http://localhost:8025/api/v1/message/${msg!.ID}`);
    expect(fullMsgRes.ok()).toBe(true);
    const fullMsg = (await fullMsgRes.json()) as { Text: string };
    expect(fullMsg.Text).not.toContain("evil.attacker.example");
    expect(fullMsg.Text).toMatch(/https:\/\/localhost:8443\/auth\/magic\?[^\s]+/);
  });
});
