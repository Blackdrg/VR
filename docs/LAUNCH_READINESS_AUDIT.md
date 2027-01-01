# Launch Readiness Audit (Workstream C)

> **Scope:** Pre-launch verification against current official Shopify App Store requirements, code-accurate legal disclosures, monitoring/backups, billing edge cases, and store listing copy.  
> **Note:** No unproven claims or metrics are included. Legal sections marked `[LEGAL_REVIEW]` require review by you and a lawyer before publishing.

---

## C.6 Official Shopify App Store Requirements Checklist

**Is Polaris required?**  
**Yes, for embedded apps in Shopify Admin.** Shopify mandates that embedded apps feel native to the Shopify Admin using Polaris components (or Polaris Web Components / Polaris 2.0 matching the refreshed Admin) and App Bridge (`ui-nav-menu` / `NavMenu`) for primary navigation.  
- Official docs: [Shopify App Design Guidelines](https://shopify.dev/docs/apps/design-guidelines) | [Polaris Web Components](https://shopify.dev/docs/api/app-home/polaris-web-components)

| Requirement | Status | Evidence / Notes | Official Link |
|---|---|---|---|
| **Polaris & App Bridge UI** | **Met (Partial / Verify Admin Pages)** | `app/routes/auth.login/route.tsx` loads Polaris web components (`s-page`, `s-section`). Embedded `/app/*` routes must be visually verified against Polaris 2.0 / refreshed Admin standards. | [App Design Guidelines](https://shopify.dev/docs/apps/design-guidelines) |
| **OAuth & Session Storage** | **Met** | Uses `@shopify/shopify-app-react-router` + Prisma session storage. | [Shopify OAuth](https://shopify.dev/docs/apps/build/authentication-authorization) |
| **Mandatory Compliance Webhooks** | **Met** | `CUSTOMERS_DATA_REQUEST`, `CUSTOMERS_REDACT`, `SHOP_REDACT` implemented with HMAC verification. | [Privacy Compliance Webhooks](https://shopify.dev/docs/apps/build/compliance/privacy-law-compliance) |
| **Shopify Billing API** | **Met (with 1 gap in C.9)** | Uses Shopify Billing API for subscriptions; `APP_SUBSCRIPTIONS_UPDATE` webhook implemented, but `SUBSCRIPTION_CHECK_DEFERRED` is not yet processed. | [Shopify Billing API](https://shopify.dev/docs/apps/launch/billing) |
| **Network Access Declarations** | **Unverified** | Must verify `shopify.app.toml` declares network access if using storefront/app proxy extensions. | [App Configuration (`shopify.app.toml`)](https://shopify.dev/docs/apps/build/cli-for-apps/app-configuration) |
| **IP Allowlisting / Dev Dashboard** | **Unverified** | Must be configured in Shopify Partners / Dev Dashboard for public apps. | [App Store Requirements](https://shopify.dev/docs/apps/launch/app-store-review/app-store-requirements) |
| **Live Staging Install & E2E Test** | **Not Met (Blocked)** | Pending live walkthrough of `docs/INSTALL_TEST.md` on staging dev store. | [App Review Process](https://shopify.dev/docs/apps/launch/app-store-review) |
| **Developer Identity Verification** | **Unverified** | Must be completed in Shopify Partners before submission. | [App Store Requirements](https://shopify.dev/docs/apps/launch/app-store-review/app-store-requirements) |

---

## C.7 Privacy Policy, Terms & Support Pages (Code-Accurate Drafts)

### 1. Privacy Policy (Code-Accurate)
- **AI Provider:** Storefront questions are sent to **Google Gemini** (`gemini-2.5-flash-lite` primary, `gemini-2.5-flash` fallback) via `@google/genai` to generate grounded answers.
- **Data Stored:**
  - **Merchant/Store:** `Shop`, `Tenant`, `Session`, `FaqCache` (cached Q&A), `AuditLog` (admin actions, webhook events, compliance requests).
  - **Shopper:** `QuestionLog` (question text, answer, timestamps), `Conversation` & `ConversationMessage` (chat history), `AtcEvent` (add-to-cart attribution). Emails/phones in cached `FaqCache` entries are masked (`[REDACTED_EMAIL]`, `[REDACTED_PHONE]`).
- **Retention & Deletion:**
  - `ConversationMessage`, `QuestionLog`, and `AtcEvent` are purged nightly by `POST /cron/retention-purge` after `tenant.retentionDays` (default **90 days**, configurable 7–365 days in `/app/settings`).
  - Unpinned `FaqCache` entries expire per `expiresAt`; `AuthSession` and `MagicLinkToken` are purged upon expiry; resolved `DeadLetterJob` rows are purged after **30 days**.
  - **AuditLog Retention Disclosure:** `AuditLog` records are **currently retained indefinitely** (except `CUSTOMERS_DATA_REQUEST` entries for a specific customer, which are deleted upon `CUSTOMERS_REDACT`). `[LEGAL_REVIEW: Confirm whether AuditLog should have a fixed retention cap, e.g., 365 days, or remain indefinite for security/compliance.]`
  - **GDPR/DPDP Redaction:** `CUSTOMERS_REDACT` deletes matching `Conversation`, `ConversationMessage`, and `CUSTOMERS_DATA_REQUEST` `AuditLog` rows for that tenant. `SHOP_REDACT` deletes/redacts store data on uninstall.
- `[LEGAL_REVIEW]` Add your legal entity name, registered address, Data Protection Officer / privacy contact email, governing law, and subprocessor list (Google Cloud / Gemini, hosting provider, database provider).

### 2. Terms of Service (Draft Outline)
- **Service Description:** AI-powered product page Q&A and objection-handling widget for Shopify stores.
- **AI Disclaimer:** Answers are generated from merchant-provided product catalog and store policy data; merchants are responsible for reviewing cached/pinned answers. `[LEGAL_REVIEW: Standard limitation of liability & indemnification clauses.]`
- **Billing & Cancellation:** Billed through Shopify Billing API; merchants may cancel anytime via Shopify Admin. `[LEGAL_REVIEW: Refund/proration policy.]`

### 3. Support Page (Draft Outline)
- **Support Email:** Configurable per store in `/app/settings` (fallback/app support email: `[INSERT_SUPPORT_EMAIL]`).
- **Response SLA:** `[INSERT_SLA, e.g., 1–2 business days]`.
- **Self-Serve Docs:** Link to installation guide, widget setup (`/app/channels`), and billing/data export (`/app/settings`).

---

## C.8 Staging Monitoring, Alerts & Database Backups

- **Errors:** Configure error tracking (e.g., Sentry or Cloud Run Error Reporting) on staging to alert on unhandled 5xx responses and webhook failures.
- **Uptime:** Configure an uptime check (e.g., UptimeRobot / Cloud Monitoring) against `/health` or `/proxy/config` every 1–5 minutes.
- **Failed Jobs:** Alert on `DeadLetterJob` table growth or `POST /cron/retention-purge` non-200 responses.
- **AI Spend:** Set a Google Cloud / Gemini API budget alert (e.g., 50%, 80%, 100% of staging monthly cap) and monitor `monthlyQuestionCap` usage.
- **Database Backups & Restore Test:**
  - Enable automated daily backups on your staging Postgres instance.
  - **Restore Test (Required before launch):** Restore the latest staging backup into a **separate** test database and verify `Shop`, `Tenant`, `FaqCache`, and `AuditLog` row counts match. *(Not yet executed — requires staging DB access.)*

---

## C.9 Deferred Subscription Cancellations

- **Finding:** In `app/routes/webhooks.app_subscriptions.update.tsx` (lines 34–46), when `APP_SUBSCRIPTIONS_UPDATE` arrives without an `admin` client, the handler logs `action: "SUBSCRIPTION_CHECK_DEFERRED"` to `AuditLog` and returns `200`.
- **Gap:** Searching the entire `app/` directory confirms **no job, cron, or loader currently processes `SUBSCRIPTION_CHECK_DEFERRED`**. If a cancellation webhook arrives without an offline session, the shop will not be paused/downgraded.
- **Recommendation:** Add a handler (e.g., in `cron.retention-purge.tsx` or `/app` loader) to query `AuditLog` for unprocessed `SUBSCRIPTION_CHECK_DEFERRED` events and verify `currentAppInstallation.activeSubscriptions` via GraphQL.

---

## C.10 Store Listing & Screenshot List (No Unproven Claims)

### Store Listing Copy (Draft)
- **App Name:** Gimik AI — Product Page Q&A
- **Tagline:** Answer shopper questions directly on your product pages using your catalog and store policies.
- **Description:**
  - Embed an inline Q&A widget on your Shopify product pages.
  - Answers are grounded in your product descriptions, variants, pricing, stock status, and store legal policies.
  - Automatically masks shopper emails and phone numbers in cached answers.
  - Includes merchant controls to pin, edit, or review answers, plus GDPR/DPDP data export and redaction tools.
- *(No unproven conversion, revenue, or percentage lift claims included.)*

### Screenshot List
1. **Storefront Widget (Desktop):** Product page showing the inline Q&A widget answering a product/sizing question.
2. **Storefront Widget (Mobile):** Mobile product page view showing responsive widget layout.
3. **Admin Overview (`/app`):** Embedded Shopify Admin dashboard.
4. **Storefront & Channels (`/app/channels`):** Widget enable/disable and configuration screen.
5. **Settings & Billing (`/app/settings`):** Plan selection, retention days, and customer data request export.
