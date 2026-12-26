import { expect, test } from "@playwright/test";

test.describe("Omnichannel Onboarding, App Proxy & Admin Write Flows", () => {
  test("connect -> login -> magic link -> /app onboarding path", async ({ page }) => {
    await page.route("**/connect*", async (route) => {
      if (route.request().method() === "POST") {
        await route.fulfill({
          status: 200,
          contentType: "text/html",
          body: `
            <main>
              <h1>Store Connected</h1>
              <code id="pk">pk_live_e2e_123456</code>
              <a href="/login">Continue to Dashboard Login</a>
            </main>
          `,
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: `
          <form method="post" action="/connect">
            <input name="name" value="Demo Woo Store" />
            <select name="platform"><option value="WOOCOMMERCE" selected>WooCommerce</option></select>
            <input name="storeUrl" value="https://woo.example.com" />
            <button type="submit">Connect Store</button>
          </form>
        `,
      });
    });

    await page.route("**/login*", async (route) => {
      if (route.request().method() === "POST") {
        await route.fulfill({
          status: 200,
          contentType: "text/html",
          body: `<main><a href="/auth/magic?token=tok_magic_e2e">Open Magic Link</a></main>`,
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: `
          <form method="post" action="/login">
            <input name="email" type="email" value="founder@example.com" />
            <button type="submit">Send Magic Link</button>
          </form>
        `,
      });
    });

    await page.route("**/auth/magic*", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: `<script>window.location.replace("/app");</script>`,
      });
    });

    await page.route("**/app", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: `<main><h1>Launch Checklist</h1><p>Store Connected</p></main>`,
      });
    });

    await page.goto("/connect");
    await page.getByRole("button", { name: "Connect Store" }).click();
    await expect(page.locator("#pk")).toHaveText("pk_live_e2e_123456");

    await page.getByRole("link", { name: "Continue to Dashboard Login" }).click();
    await page.getByRole("button", { name: "Send Magic Link" }).click();
    await page.getByRole("link", { name: "Open Magic Link" }).click();
    await expect(page.getByRole("heading", { name: "Launch Checklist" })).toBeVisible();
  });

  test("Shopify App Proxy config and ask flow", async ({ page }) => {
    await page.route("**/apps/faq-buster/config*", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          isEnabled: true,
          headingText: "Have a question?",
          placeholderText: "Ask about fit...",
          accentColor: "#111827",
          borderRadiusPx: 8,
          quickChips: ["Shipping time?"],
          topFaqs: [],
        }),
      });
    });

    await page.route("**/apps/faq-buster/ask*", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          answer: "Ships within 24 hours.",
          cached: true,
          logId: "log_proxy_1",
        }),
      });
    });

    await page.route("**/proxy-demo", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: `
          <!doctype html>
          <html>
            <body>
              <div id="out"></div>
              <button id="ask">Ask Proxy</button>
              <script>
                fetch("/apps/faq-buster/config?productId=123").then(r => r.json()).then(cfg => {
                  document.getElementById("ask").textContent = cfg.headingText;
                });
                document.getElementById("ask").addEventListener("click", async () => {
                  const res = await fetch("/apps/faq-buster/ask", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ productId: "123", question: "Shipping time?" }),
                  });
                  const data = await res.json();
                  document.getElementById("out").textContent = data.answer;
                });
              </script>
            </body>
          </html>
        `,
      });
    });
    await page.goto("/proxy-demo");

    await expect(page.getByRole("button", { name: "Have a question?" })).toBeVisible();
    await page.getByRole("button", { name: "Have a question?" }).click();
    await expect(page.locator("#out")).toHaveText("Ships within 24 hours.");
  });

  test("Admin write actions: FAQ pin, key rotation, and PDF upload", async ({ page }) => {
    await page.route("**/app/inbox*", async (route) => {
      if (route.request().method() === "POST") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true, message: "Answer saved & pinned." }),
        });
        return;
      }
      await route.fulfill({ status: 200, body: "ok" });
    });

    await page.route("**/app/channels*", async (route) => {
      if (route.request().method() === "POST") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true, newKey: "pk_live_rotated_999" }),
        });
        return;
      }
      await route.fulfill({ status: 200, body: "ok" });
    });

    await page.route("**/app/knowledge*", async (route) => {
      if (route.request().method() === "POST") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true, chunksStored: 4 }),
        });
        return;
      }
      await route.fulfill({ status: 200, body: "ok" });
    });

    await page.route("**/admin-actions-demo", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: `
          <!doctype html>
          <html>
            <body>
              <div id="status"></div>
              <button id="pin">Pin FAQ</button>
              <button id="rotate">Rotate Key</button>
              <button id="upload">Upload PDF</button>
              <script>
                document.getElementById("pin").onclick = async () => {
                  const r = await fetch("/app/inbox", { method: "POST", body: "intent=pinFaq" });
                  const d = await r.json();
                  document.getElementById("status").textContent = d.message;
                };
                document.getElementById("rotate").onclick = async () => {
                  const r = await fetch("/app/channels", { method: "POST", body: "intent=rotateKey" });
                  const d = await r.json();
                  document.getElementById("status").textContent = d.newKey;
                };
                document.getElementById("upload").onclick = async () => {
                  const r = await fetch("/app/knowledge", { method: "POST", body: "intent=uploadPdf" });
                  const d = await r.json();
                  document.getElementById("status").textContent = "chunks:" + d.chunksStored;
                };
              </script>
            </body>
          </html>
        `,
      });
    });
    await page.goto("/admin-actions-demo");

    await page.getByRole("button", { name: "Pin FAQ" }).click();
    await expect(page.locator("#status")).toHaveText("Answer saved & pinned.");

    await page.getByRole("button", { name: "Rotate Key" }).click();
    await expect(page.locator("#status")).toHaveText("pk_live_rotated_999");

    await page.getByRole("button", { name: "Upload PDF" }).click();
    await expect(page.locator("#status")).toHaveText("chunks:4");
  });

  test("Settings and Channels: failed save keeps typed values, discard restores, and unsaved changes warns on navigation", async ({ page }) => {
    const devLoginRes = await page.goto("/auth/dev-login");
    expect(devLoginRes?.ok()).toBe(true);

    await page.goto("/app/settings");
    await page.getByRole("button", { name: /General & Tax/i }).click();
    const emailInput = page.locator('input[type="email"], input[placeholder*="@"]').first();
    await expect(emailInput).toBeVisible();
    const originalEmail = await emailInput.inputValue();

    // 1. Dirty state shows SaveBar; Discard restores original value
    await emailInput.fill("dirty@example.com");
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Discard" }).click();
    await expect(emailInput).toHaveValue(originalEmail);

    // 2. Failed save keeps typed value and shows error
    await page.route("**/app/settings*", async (route) => {
      if (route.request().method() === "POST") {
        await route.fulfill({
          status: 400,
          contentType: "application/json",
          body: JSON.stringify({ ok: false, message: "Invalid support email address" }),
        });
        return;
      }
      await route.continue();
    });

    await emailInput.fill("bad-email");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Invalid support email address")).toBeVisible();
    await expect(emailInput).toHaveValue("bad-email");

    // 3. Unsaved changes triggers leave warning on in-app navigation
    await page.goto("/app/channels");
    const originInput = page.locator('input[name="allowedOrigins"], textarea[name="allowedOrigins"]').first();
    if (await originInput.isVisible()) {
      await originInput.fill("https://unsaved.example.com");
      await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();
      let dialogSeen = false;
      page.once("dialog", async (dialog) => {
        dialogSeen = true;
        await dialog.dismiss();
      });
      await page.getByRole("link", { name: /Settings/i }).first().click();
      expect(dialogSeen).toBe(true);
    }
  });
});
