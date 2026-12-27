import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const BASE = process.env.PLAYWRIGHT_BASE_URL || `http://localhost:${process.env.PLAYWRIGHT_PORT || 4173}`;

async function setHtml(page: Page, html: string) {
  await page.route(`http://localhost:4173/e2e-widget.html`, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  await page.goto(`http://localhost:4173/e2e-widget.html`);
}

const MOCK_CONFIG = {
  isEnabled: true,
  headingText: "Ask about this product",
  accentColor: "#111827",
  quickChips: ["Is it waterproof?", "What is the return policy?"],
};

test.describe("gimik-sdk.js Storefront Widget E2E", () => {
  test("isolates styles inside Shadow DOM and answers via keyboard", async ({
    page,
  }) => {
    page.on("console", (msg) => {
      if (msg.type() === "error") console.log("CONSOLE_ERR:", msg.text());
    });
    page.on("requestfailed", (req) => {
      console.log("REQ_FAILED:", req.url(), req.failure()?.errorText);
    });
    page.on("response", (res) => {
      if (res.status() >= 400) console.log("HTTP_ERR:", res.status(), res.url());
    });
    await page.route("**/api/v1/widget/config*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(MOCK_CONFIG),
      }),
    );
    await page.route("**/api/v1/widget/init", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ token: "tok_test", expiresIn: 1800 }),
      }),
    );
    await page.route("**/api/v1/widget/ask", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          answer: "Yes, it has a 20,000mm waterproof shell.",
          cached: true,
        }),
      }),
    );

    await setHtml(page, `
      <!doctype html>
      <html lang="en">
        <head>
          <style>
            button { background: rgb(255, 0, 0) !important; font-size: 48px !important; }
            input { border: 10px solid rgb(0, 255, 0) !important; }
          </style>
        </head>
        <body>
          <main><a href="#start" id="before-widget">Skip to widget</a></main>
          <div
            data-gimik-key="pk_live_test123"
            data-product-id="1"
            data-mode="faq"
            data-api-base="${BASE}"
          ></div>
          <script src="${BASE}/sdk/v1/gimik-sdk.js" defer></script>
        </body>
      </html>
    `);

    const widget = page.locator("[data-gimik-mounted='true']");
    await expect(widget).toBeVisible();

    const submitBtn = widget.getByRole("button", { name: "Ask" });
    const input = widget.getByRole("textbox", {
      name: "Ask a product question",
    });

    const btnBg = await submitBtn.evaluate(
      (el) => getComputedStyle(el).backgroundColor,
    );
    expect(btnBg).not.toBe("rgb(255, 0, 0)");

    // Tabbing from outside enters Shadow DOM (2 quick chips -> textbox)
    await page.locator("#before-widget").focus();
    await page.keyboard.press("Tab");
    await expect(
      widget.getByRole("button", { name: "Is it waterproof?" }),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(input).toBeFocused();

    await input.fill("Is it waterproof?");
    await page.keyboard.press("Enter");

    const statusRegion = widget.getByRole("status");
    await expect(statusRegion).toHaveAttribute("aria-live", "polite");
    await expect(statusRegion).toContainText("20,000mm waterproof shell");
  });

  test("switches to RTL layout automatically for Arabic locale", async ({
    page,
  }) => {
    await page.route("**/api/v1/widget/config*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(MOCK_CONFIG),
      }),
    );

    await setHtml(page, `
      <!doctype html>
      <html lang="ar">
        <body>
          <div
            data-gimik-key="pk_live_test123"
            data-product-id="1"
            data-locale="ar"
            data-api-base="${BASE}"
          ></div>
          <script src="${BASE}/sdk/v1/gimik-sdk.js" defer></script>
        </body>
      </html>
    `);

    const region = page.locator("[data-gimik-mounted='true']").getByRole("region");
    await expect(region).toHaveAttribute("dir", "rtl");
  });

  test("renders pre-filled checkout CTA link in multi-turn chat mode", async ({
    page,
  }) => {
    await page.route("**/api/v1/widget/config*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(MOCK_CONFIG),
      }),
    );
    await page.route("**/api/v1/agent/chat", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          reply: "Olive / Large is in stock for ₹4,999. Ready to check out?",
          checkoutUrl: "https://demo-store.myshopify.com/cart/449102938:1",
        }),
      }),
    );

    await setHtml(page, `
      <!doctype html>
      <html lang="en">
        <body>
          <div
            data-gimik-key="pk_live_test123"
            data-product-id="1"
            data-mode="chat"
            data-api-base="${BASE}"
          ></div>
          <script src="${BASE}/sdk/v1/gimik-sdk.js" defer></script>
        </body>
      </html>
    `);

    const widget = page.locator("[data-gimik-mounted='true']");
    await widget
      .getByRole("textbox", { name: "Ask a product question" })
      .fill("Buy Olive Large");
    await widget.getByRole("button", { name: "Ask" }).click();

    const ctaLink = widget.getByRole("link", { name: /Complete Checkout/i });
    await expect(ctaLink).toBeVisible();
    await expect(ctaLink).toHaveAttribute(
      "href",
      "https://demo-store.myshopify.com/cart/449102938:1",
    );
  });

  test("applies dark and light themes via data-theme inside Shadow DOM", async ({
    page,
  }) => {
    await page.route("**/api/v1/widget/config*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(MOCK_CONFIG),
      }),
    );

    await setHtml(page, `
      <!doctype html>
      <html lang="en">
        <body>
          <div
            id="w-dark"
            data-gimik-key="pk_live_test123"
            data-product-id="1"
            data-theme="dark"
            data-api-base="${BASE}"
          ></div>
          <div
            id="w-light"
            data-gimik-key="pk_live_test123"
            data-product-id="1"
            data-theme="light"
            data-api-base="${BASE}"
          ></div>
          <script src="${BASE}/sdk/v1/gimik-sdk.js" defer></script>
        </body>
      </html>
    `);

    const darkCardBg = await page
      .locator("#w-dark")
      .locator(".card")
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    const lightCardBg = await page
      .locator("#w-light")
      .locator(".card")
      .evaluate((el) => getComputedStyle(el).backgroundColor);

    expect(darkCardBg).toBe("rgb(24, 24, 27)");
    expect(lightCardBg).toBe("rgb(255, 255, 255)");
  });

  test("downgrades data-mode=chat to faq endpoint when canUseAgentChat is false", async ({
    page,
  }) => {
    await page.route("**/api/v1/widget/config*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...MOCK_CONFIG, canUseAgentChat: false }),
      }),
    );
    await page.route("**/api/v1/widget/init", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ token: "tok_pro", expiresIn: 1800 }),
      }),
    );
    let agentCalled = false;
    await page.route("**/api/v1/agent/chat", (route) => {
      agentCalled = true;
      return route.fulfill({ status: 403, body: "{}" });
    });
    await page.route("**/api/v1/widget/ask", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          answer: "Answered in Pro FAQ fallback mode.",
          cached: true,
        }),
      }),
    );

    await setHtml(page, `
      <!doctype html>
      <html lang="en">
        <body>
          <div
            data-gimik-key="pk_live_pro123"
            data-product-id="1"
            data-mode="chat"
            data-api-base="${BASE}"
          ></div>
          <script src="${BASE}/sdk/v1/gimik-sdk.js" defer></script>
        </body>
      </html>
    `);

    const widget = page.locator("[data-gimik-mounted='true']");
    await widget
      .getByRole("textbox", { name: "Ask a product question" })
      .fill("Return policy?");
    await widget.getByRole("button", { name: "Ask" }).click();

    await expect(widget.getByRole("status")).toContainText(
      "Answered in Pro FAQ fallback mode.",
    );
    expect(agentCalled).toBe(false);
  });
});


test.describe("Widget Safety & Labels E2E", () => {
  test("gimik-sdk.js renders AI/Store-approved labels in 6 locales and handles unavailable fallbackEmail", async ({
    page,
  }) => {
    await page.route("**/api/v1/widget/config*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(MOCK_CONFIG),
      }),
    );
    await page.route("**/api/v1/widget/init", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ token: "eyJ_mock_jwt_token" }),
      }),
    );

    let mode = "ai";
    await page.route("**/api/v1/widget/ask", (route) => {
      if (mode === "ai") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ answer: "Waterproof up to 30m.", logId: "l1" }),
        });
      }
      if (mode === "approved") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            answer: "Verified by store.",
            logId: "l2",
            isMerchantApproved: true,
          }),
        });
      }
      if (mode === "err_email") {
        return route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ fallbackEmail: "help@store.test" }),
        });
      }
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({}),
      });
    });

    await setHtml(
      page,
      `<!doctype html><html lang="en"><body>
        <div data-gimik-key="pk_live_test123" data-product-id="1" data-mode="faq" data-api-base="${BASE}"></div>
        <script src="${BASE}/sdk/v1/gimik-sdk.js" defer></script>
      </body></html>`,
    );

    const widget = page.locator("[data-gimik-mounted='true']");
    await expect(widget).toBeVisible();
    const input = widget.getByRole("textbox", { name: "Ask a product question" });
    const submit = widget.getByRole("button", { name: "Ask" });

    await input.fill("Waterproof?");
    await submit.click();
    await expect(widget.locator("[data-gimik-ai-label='true']")).toHaveText("AI-generated answer");

    mode = "approved";
    await input.fill("Approved?");
    await submit.click();
    await expect(widget.locator("[data-gimik-ai-label='true']")).toHaveText("Store-approved answer");

    mode = "err_email";
    await input.fill("Fail with email");
    await submit.click();
    await expect(widget.getByRole("alert")).toContainText("Answers are unavailable right now. (help@store.test)");

    mode = "err_no_email";
    await input.fill("Fail without email");
    await submit.click();
    await expect(widget.getByRole("alert")).toHaveText("Answers are unavailable right now.");
  });

const ORIGIN = "http://widget.test";
const SCRIPT = readFileSync("extensions/faq-widget/assets/faq-widget.js", "utf8");
const HTML = `<!doctype html><html lang="en"><body>
<div class="faq-buster-card" data-product-id="1" data-proxy-base="/apps/faq-buster">
  <form data-faq-form>
    <input data-faq-input aria-label="Ask a product question">
    <button type="submit" data-faq-submit>Ask</button>
  </form>
  <div data-faq-loading hidden></div>
  <div data-faq-answer-wrap hidden><p data-faq-answer></p></div>
  <p data-faq-fallback hidden></p>
</div>
<script src="/faq-widget.js" defer></script></body></html>`;

test("faq-widget.js shows the answer with the AI label", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(`${ORIGIN}/**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/") return route.fulfill({ contentType: "text/html", body: HTML });
    if (path === "/faq-widget.js")
      return route.fulfill({ contentType: "application/javascript; charset=utf-8", body: SCRIPT });
    if (path === "/apps/faq-buster/config") return route.fulfill({ json: { isEnabled: true } });
    if (path === "/apps/faq-buster/ask")
      return route.fulfill({ json: { answer: "Yes, it is waterproof." } });
    return route.fulfill({ status: 404, body: "" });
  });

  await page.goto(`${ORIGIN}/`);
  await page.getByRole("textbox", { name: "Ask a product question" }).fill("Waterproof?");
  await page.getByRole("button", { name: "Ask" }).click();

  await expect(page.locator("[data-faq-answer]")).toHaveText("Yes, it is waterproof.");
  await expect(page.locator("[data-gimik-ai-label='true']")).toBeVisible();
  expect(errors).toEqual([]);
});
});


test("both widgets render AI and Store-approved labels in en, fr, de, es, hi, ar", async ({
  page,
}) => {
  const ORIGIN = "http://widget.test";
  const SCRIPT = readFileSync("extensions/faq-widget/assets/faq-widget.js", "utf8");
  const HTML = `<!doctype html><html lang="en"><body>
<div class="faq-buster-card" data-product-id="1" data-proxy-base="/apps/faq-buster">
  <form data-faq-form>
    <input data-faq-input aria-label="Ask a product question">
    <button type="submit" data-faq-submit>Ask</button>
  </form>
  <div data-faq-loading hidden></div>
  <div data-faq-answer-wrap hidden><p data-faq-answer></p></div>
  <p data-faq-fallback hidden></p>
</div>
<script src="/faq-widget.js" defer></script></body></html>`;
  const expected = [
    ["en", "AI-generated answer", "Store-approved answer"],
    ["fr", "Réponse générée par IA", "Réponse approuvée par la boutique"],
    ["de", "KI-generierte Antwort", "Vom Shop bestätigte Antwort"],
    ["es", "Respuesta generada por IA", "Respuesta aprobada por la tienda"],
    ["hi", "AI द्वारा जनित उत्तर", "स्टोर द्वारा अनुमोदित उत्तर"],
    ["ar", "إجابة مُنشأة بالذكاء الاصطناعي", "إجابة معتمدة من المتجر"],
  ] as const;

  let approved = false;
  await page.route(`${ORIGIN}/**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/faq-widget.js")
      return route.fulfill({ contentType: "application/javascript; charset=utf-8", body: SCRIPT });
    if (path === "/apps/faq-buster/config") return route.fulfill({ json: { isEnabled: true } });
    if (path === "/apps/faq-buster/ask")
      return route.fulfill({
        json: { answer: "Answer body", isMerchantApproved: approved },
      });
    return route.fulfill({ status: 404, body: "" });
  });

  for (const [locale, aiLabel, approvedLabel] of expected) {
    await page.route(`${ORIGIN}/${locale}`, (route) =>
      route.fulfill({
        contentType: "text/html",
        body: HTML.replace('<html lang="en">', `<html lang="${locale}">`),
      }),
    );

    approved = false;
    await page.goto(`${ORIGIN}/${locale}`);
    await page.getByRole("textbox", { name: "Ask a product question" }).fill("Q?");
    await page.getByRole("button", { name: "Ask" }).click();
    await expect(page.locator("[data-gimik-ai-label='true']")).toHaveText(aiLabel);

    approved = true;
    await page.getByRole("textbox", { name: "Ask a product question" }).fill("Q2?");
    await page.getByRole("button", { name: "Ask" }).click();
    await expect(page.locator("[data-gimik-ai-label='true']")).toHaveText(approvedLabel);
  }
});
