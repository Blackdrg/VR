# Shopify App Store Review & Launch Checklist

Verify every item below before clicking **Submit for review** in the Shopify Partner Dashboard:

## 1. Embedded Auth & Security
- [ ] All `/app/*` routes authenticate via Shopify App Bridge session tokens (`authenticate.admin(request)` / `requireDashboardAuth`) — no third-party cookie-based embedded auth.
- [ ] `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, and `SHOPIFY_APP_URL` match the Partner Dashboard app configuration.
- [ ] Security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy`, and Shopify `frame-ancestors` CSP via `addDocumentResponseHeaders`) are present on document responses.

## 2. Mandatory GDPR Compliance Webhooks & HMAC
- [ ] `customers/data_request`, `customers/redact`, and `shop/redact` are subscribed in `shopify.app.toml` -> `/webhooks/compliance` and verified with `authenticate.webhook(request)` (returns `401` on invalid HMAC).
- [ ] `app/uninstalled` -> `/webhooks/app/uninstalled` wipes OAuth `Session` rows, disables `WidgetConfig.isEnabled`, and resets billing state idempotently.
- [ ] `shop/redact` permanently deletes `Shop`, `Session`, and any linked `Tenant` data.

## 3. Storefront Performance & Theme App Extension
- [ ] `extensions/faq-widget/blocks/faq-box.liquid` is placed on the Product template and uses `<script defer>` + App Proxy (`/apps/faq-buster/*`).
- [ ] App Proxy endpoints (`/proxy/config`, `/proxy/ask`) verify Shopify App Proxy HMAC-SHA256 (`verifyAppProxyHmac`).
- [ ] Storefront Lighthouse Performance score drops by **< 5 points** (lazy `IntersectionObserver` hydration + 4s outage timeout).

## 4. Billing, Legal & Support URLs
- [ ] Shopify Managed Pricing plans (`Free`, `Pro`, `Growth`) are configured in the Partner Dashboard and synced via `/app/billing` + `/webhooks/app_subscriptions/update`.
- [ ] Public `/privacy`, `/terms`, and `/support` URLs return `200 OK` and are linked in the Shopify App Store listing.
- [ ] `GET /health` returns `200 {"ok":true}` against production PostgreSQL.

---

## 5. App Store Listing Copy (Sized to Shopify Limits)

- **App Name (max 30 chars):** `Gimik AI Product FAQ` (20 chars)
- **Tagline (max 62 chars):** `Instant AI product Q&A that busts objections and boosts sales` (61 chars)
- **Primary Category:** `Store design > Product page` / **Secondary:** `Customer support > FAQ`
- **App Introduction (max 100 chars):** `Turn product page doubts into checkouts with variant-aware AI answers, sub-100ms FAQ caching, and SEO schema.`

### Key Benefits
1. **Variant-Aware Grounded Answers:** Automatically detects the shopper's selected size or colour, checks live stock and price, and falls back to your support email when data isn't in your store.
2. **Sub-100ms Smart Cache & SEO JSON-LD:** Caches frequent product questions for instant replies and injects structured `schema.org/FAQPage` markup automatically.
3. **Objection Intelligence & GMV Attribution:** Clusters shopper questions into weekly themes, highlights missing product-page details, and tracks Add-to-Cart and order revenue driven by Q&A.

---

## 6. Reviewer Testing Instructions (Paste into Partner Dashboard)

1. **Install & Embedded Auth (App Bridge):**
   - Install the app on a Shopify Development Store running Online Store 2.0 (e.g., Dawn theme).
   - Confirm `/app` loads seamlessly inside Shopify Admin using App Bridge session tokens (works with third-party cookies blocked).
   - Billing uses **Shopify Managed Pricing**; no external Stripe/Razorpay links are exposed inside Shopify Admin.
2. **Initial Catalog Sync & Sandbox Verification:**
   - Click **"Sync Catalog"** on `/app` to ingest store products, variants, and shipping/refund policies.
   - Navigate to **AI Sandbox** (`/app/sandbox`), select any synced product, and submit a question based on its description (e.g., *"What material is this made of?"*).
   - Confirm the grounded answer returns with latency and source tags. Ask an unrelated question not in the store data (e.g., *"Do you offer helicopter delivery?"*) to verify automatic support-email fallback.
3. **Enable Theme App Extension (Online Store 2.0):**
   - From `/app`, click **"Open Theme Editor"** to deep-link into the Product template.
   - Add the **Gimik Product FAQ** App Block directly below the **Add to Cart** button and click **Save**.
   - Open any product page on the storefront, switch variants, and click a quick-question chip or type a custom question.
   - Verify the answer reflects the selected variant's live price/stock and that inspecting `<script type="application/ld+json">` shows valid `FAQPage` markup.
4. **Q&A Pinning, Customization & Uninstall:**
   - Open `/app/customize` to change the accent colour or quick chips, save, and refresh the product page to verify live updates.
   - Open `/app/questions` to pin a manual answer override and confirm the storefront serves the pinned reply instantaneously from cache.
   - Uninstall the app to verify `app/uninstalled` cleanly revokes sessions and disables the widget.
