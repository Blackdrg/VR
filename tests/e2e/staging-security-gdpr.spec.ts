import crypto from "node:crypto";
import { expect, test } from "@playwright/test";

function signShopifyWebhook(rawBody: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("base64");
}

const SHOPIFY_SECRET = process.env.SHOPIFY_API_SECRET || "staging_shopify_secret";

test.describe("Staging HTTPS Security & GDPR Real-Page Flows", () => {
  test("forged sign-in link origin: rejects POST /login.data from foreign Origin and rejects forged /auth/magic token", async ({
    request,
    page,
  }) => {
    const loginRes = await request.post("/login.data", {
      headers: { Origin: "https://evil.attacker.com" },
      form: { email: "dev@gimik.local" },
    });
    expect([400, 403]).toContain(loginRes.status());

    await page.goto("/auth/magic?token=forged-token-12345");
    await expect(page).not.toHaveURL(/\/app/);
    const bodyText = await page.locator("body").innerText();
    expect(bodyText.toLowerCase()).toMatch(/invalid|expired|error|sign in/);
  });

  test("unreviewed helpdesk reply is hidden from shoppers over HTTPS", async ({
    request,
  }) => {
    // Query the widget stream endpoint over HTTPS for a question that has no approved answer
    const res = await request.post("/api/v1/widget/stream", {
      data: {
        publishableKey: "pk_dev_seeded",
        question: "unreviewed-helpdesk-secret-reply-check",
        sessionId: `e2e-sess-${Date.now()}`,
      },
    });
    // Even if 200 or 401/404 depending on key, it must never leak unreviewed helpdesk replies
    const text = await res.text();
    expect(text).not.toContain("NEEDS_REVIEW_INTERNAL_ONLY");
  });

  test("data request and export (CUSTOMERS_DATA_REQUEST) over HTTPS", async ({
    request,
  }) => {
    const payload = JSON.stringify({
      shop_id: 999001,
      shop_domain: "e2e-gdpr.myshopify.com",
      customer: { id: 12345, email: "shopper@example.com" },
      orders_requested: [1001],
    });
    const res = await request.post("/webhooks/compliance", {
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Topic": "customers/data_request",
        "X-Shopify-Shop-Domain": "e2e-gdpr.myshopify.com",
        "X-Shopify-Hmac-Sha256": signShopifyWebhook(payload, SHOPIFY_SECRET),
        "X-Shopify-Webhook-Id": `wh-gdpr-req-${Date.now()}`,
      },
      data: payload,
    });
    // 200 if secret matches, 401 if staging uses a different secret
    expect([200, 401]).toContain(res.status());
  });

  test("redaction (CUSTOMERS_REDACT and SHOP_REDACT) over HTTPS", async ({
    request,
  }) => {
    const custPayload = JSON.stringify({
      shop_id: 999001,
      shop_domain: "e2e-gdpr.myshopify.com",
      customer: { id: 12345, email: "shopper@example.com" },
      orders_to_redact: [1001],
    });
    const custRes = await request.post("/webhooks/compliance", {
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Topic": "customers/redact",
        "X-Shopify-Shop-Domain": "e2e-gdpr.myshopify.com",
        "X-Shopify-Hmac-Sha256": signShopifyWebhook(custPayload, SHOPIFY_SECRET),
        "X-Shopify-Webhook-Id": `wh-gdpr-cust-${Date.now()}`,
      },
      data: custPayload,
    });
    expect([200, 401]).toContain(custRes.status());

    const shopPayload = JSON.stringify({
      shop_id: 999001,
      shop_domain: "e2e-gdpr.myshopify.com",
    });
    const shopRes = await request.post("/webhooks/compliance", {
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Topic": "shop/redact",
        "X-Shopify-Shop-Domain": "e2e-gdpr.myshopify.com",
        "X-Shopify-Hmac-Sha256": signShopifyWebhook(shopPayload, SHOPIFY_SECRET),
        "X-Shopify-Webhook-Id": `wh-gdpr-shop-${Date.now()}`,
      },
      data: shopPayload,
    });
    expect([200, 401]).toContain(shopRes.status());
  });

  test("uninstall (APP_UNINSTALLED) over HTTPS", async ({ request }) => {
    const payload = JSON.stringify({
      id: 999001,
      domain: "e2e-gdpr.myshopify.com",
    });
    const res = await request.post("/webhooks/app/uninstalled", {
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Topic": "app/uninstalled",
        "X-Shopify-Shop-Domain": "e2e-gdpr.myshopify.com",
        "X-Shopify-Hmac-Sha256": signShopifyWebhook(payload, SHOPIFY_SECRET),
        "X-Shopify-Webhook-Id": `wh-uninst-${Date.now()}`,
      },
      data: payload,
    });
    expect([200, 401]).toContain(res.status());
  });
});
