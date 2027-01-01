# Gimik Compliance & Documentation Audit

**Audit Date:** 2026-12-29  
**Scope:** `app/routes/*`, `docs/*`, `LEGAL_DRAFTS.md`, `README.md`, `API.md`, `CHANGELOG.md`, `SECURITY.md`, `INCIDENT_RUNBOOK.md`, `extensions/faq-widget/*`, `prisma/schema.prisma`.

---

## 1. Compliance & Documentation Inventory

| Item | Status | Where | Required / Optional (Official Source) |
| :--- | :--- | :--- | :--- |
| **Privacy Policy** | **Incomplete** | `app/routes/privacy.tsx`, `docs/legal/PRIVACY_POLICY.md`, `PRIVACY.md` | **Required** — EU GDPR Art. 13/14, India DPDP Act 2023 Sec. 5, Shopify App Store Requirements (Partner Terms / App Review). Missing `[OWNER]` placeholders & `[LAWYER]` review banner in route; inconsistent across `PRIVACY.md` vs `privacy.tsx`. |
| **Terms of Service** | **Incomplete** | `app/routes/terms.tsx`, `docs/legal/TERMS_OF_SERVICE.md` | **Required** — Contract formation & SaaS liability/AI disclaimers; Shopify App Store Requirements. Missing version tracking, `[OWNER]`/`[LAWYER]` markers, and signup acceptance recording. |
| **Cookie Policy** | **Missing** | None | **Required** — EU ePrivacy Directive Art. 5(3) / GDPR, India DPDP Act. App uses strictly necessary session cookies (`__session` / `gimik_session`) and widget `localStorage`; no non-essential tracking cookies, so a Cookie Policy page explaining strictly necessary storage is required (no consent banner needed if no non-essential cookies). |
| **Data Processing Agreement (DPA)** | **Incomplete** | `LEGAL_DRAFTS.md` (summary only) | **Required** — EU GDPR Art. 28 (Gimik acts as Data Processor for storefront shoppers on behalf of Merchants). Needs a dedicated public/downloadable `/dpa` route and `docs/legal/DPA.md`. |
| **Subprocessor List** | **Incomplete** | Mentioned inside `app/routes/privacy.tsx` & `LEGAL_DRAFTS.md` | **Required** — EU GDPR Art. 28(2)/(4) (general written authorization requires informing controllers of subprocessors). Needs a dedicated `/subprocessors` route or clear section linked from DPA & Privacy Policy. |
| **Acceptable Use Policy (AUP)** | **Incomplete** | Section 4 of `app/routes/terms.tsx` | **Optional / Best Practice** (Required by SaaS & AI provider terms such as Google Gemini API Terms). Currently brief; should be clear and linked. |
| **Refund & Cancellation Policy** | **Incomplete** | Section 3 of `app/routes/terms.tsx`, `LEGAL_DRAFTS.md` | **Required** — Consumer/Merchant protection & payment gateway (Stripe / Razorpay / Shopify Managed Pricing) compliance. Needs `[OWNER]` placeholder for exact refund window/terms. |
| **Data Retention & Deletion** | **Exists (Incomplete docs)** | `app/routes/cron.retention-purge.tsx`, `app/routes/privacy.tsx` | **Required** — EU GDPR Art. 5(1)(e) & Art. 17, India DPDP Act Sec. 8(7). Code implements 90-day purge & `shop/redact`; needs clear documentation. |
| **Security Page** | **Incomplete** | `SECURITY.md` (root), no public `/security` route | **Optional / Best Practice** (Recommended for Shopify Plus & enterprise merchants). |
| **Contact Page** | **Incomplete** | `app/routes/support.tsx` (email only), no `/contact` or Grievance Officer info | **Required** — India DPDP Act Sec. 13 (Grievance Officer contact), EU GDPR Art. 13(1)(a). Needs `[OWNER]` contact/Grievance Officer placeholders. |
| **AI Disclosure & Notice (Widget, Voice, WhatsApp)** | **Incomplete** | `app/routes/terms.tsx` (general), `extensions/faq-widget/`, `app/services/whatsapp-voice.server.ts` | **Required** — EU AI Act Art. 50 (transparency for AI interaction), WhatsApp Business Policy, India DPDP Act Sec. 5. Needs explicit disclosure for AI answers, voice note transcription, and WhatsApp messaging. |
| **Consent & Terms Agreement at Signup** | **Missing** | `app/routes/connect.tsx`, `app/routes/login.tsx` | **Required** — Contract enforceability & GDPR/DPDP lawful basis. Signup/connect flow has no checkbox/acknowledgment of Terms & Privacy Policy and does not record accepted version/timestamp. |
| **Data Access, Export & Deletion Requests** | **Exists** | `app/routes/app.export.$type.tsx`, `app/routes/app.settings.tsx` | **Required** — EU GDPR Art. 15, 17, 20; India DPDP Act Sec. 11, 12. |
| **Shopify Privacy Webhooks** | **Exists** | `app/routes/webhooks.compliance.tsx` | **Required** — Shopify Mandatory Compliance Webhooks (`customers/data_request`, `customers/redact`, `shop/redact`). |
| **India DPDP & EU GDPR Items (Lawyer Confirmation)** | **Incomplete** | `app/routes/privacy.tsx`, `LEGAL_DRAFTS.md` | **Required** — India DPDP Act 2023 (Data Fiduciary/Processor, Grievance Officer, Consent Notice) & EU GDPR (Lawful basis, SCCs/international transfers, DPO/Representative). Must be marked `[LAWYER]` for legal counsel confirmation. |
| **Merchant Setup Guide** | **Exists** | `PILOT_GUIDE.md`, `app/routes/support.tsx` | **Optional / Best Practice** (Required for Shopify App Review usability). |
| **Help / FAQ** | **Incomplete** | `app/routes/support.tsx` (very brief) | **Optional / Best Practice** — Expand `/support` with merchant FAQ & troubleshooting. |
| **API Docs** | **Exists** | `API.md` | **Optional / Best Practice** |
| **Changelog** | **Exists** | `CHANGELOG.md` | **Optional / Best Practice** |
| **Admin Runbooks** | **Exists** | `INCIDENT_RUNBOOK.md`, `docs/BACKUP_RUNBOOK.md`, `docs/RESTORE_RUNBOOK.md`, `docs/LAUNCH_RUNBOOK.md` | **Optional / Best Practice** |

---

## 2. Technical Audit: Cookies, Browser Storage, Third-Party Services & Personal Data

### A. Cookies (`Set-Cookie` / `document.cookie`)
1. **Merchant Auth Session Cookie (`gimik_session` / `__session`)**: Set via `Set-Cookie` in `app/routes/connect.tsx`, `app/routes/auth.magic.tsx`, `app/routes/auth.dev-login.tsx`, and cleared in `app/routes/logout.tsx`. `HttpOnly`, `SameSite=Lax`. **Strictly necessary** for authentication.
2. **Shopify Embedded Session**: Managed by `@shopify/shopify-app-session-storage-prisma` (`app/shopify.server.ts`) via App Bridge / OAuth. **Strictly necessary** for Shopify Admin embedded app.
3. **Non-Essential / Tracking / Advertising Cookies**: **None found.** No Google Analytics (`gtag`), PostHog, Mixpanel, Facebook Pixel, or third-party ad cookies are loaded.

### B. Browser Storage (`localStorage` / `sessionStorage`)
1. **`extensions/faq-widget/assets/faq-widget.js`**: Uses `localStorage` for widget functional state (e.g., helpfulness vote deduplication, shopper session/timestamp state). **Strictly necessary / functional** for widget operation; no cross-site tracking.

### C. Third-Party Services (Subprocessors)
1. **Google Gemini API** (`@google/genai`): AI answer generation, embeddings, and WhatsApp voice note transcription (`app/services/whatsapp-voice.server.ts`).
2. **Google Cloud Platform (GCP)**: Hosting, Cloud Run, Cloud Tasks, PostgreSQL + `pgvector` database.
3. **Shopify**: OAuth, Admin GraphQL API, App Proxy, Managed Pricing billing, Compliance Webhooks.
4. **Stripe**: Subscription billing for standalone (non-Shopify) merchants.
5. **Razorpay**: Subscription billing for standalone (non-Shopify) merchants in India/global.
6. **Meta / WhatsApp Cloud API** (`graph.facebook.com`): WhatsApp messaging & voice media download (`app/channels/whatsapp.adapter.ts`).
7. **Upstash Redis**: Distributed rate limiting.
8. **Resend**: Transactional emails (magic links, onboarding/weekly digests).
9. **WooCommerce / BigCommerce**: Optional merchant-connected store adapters (`app/adapters/woocommerce.adapter.ts`, `app/adapters/bigcommerce.adapter.ts`).

### D. Personal Data Processed
1. **Merchant Data**: Store domain, merchant email (`User.email`), encrypted store API credentials (`StoreConnection`, AES-256-GCM), billing IDs, GSTIN/tax details (`app/services/tax-invoicing.server.ts`).
2. **Shopper Data**: Questions & AI answers (`QuestionLog`, `ConversationMessage` — PII redacted/masked before storage via `redactPii()` / `maskPii()`), WhatsApp ID/phone (`WhatsAppContact`), order verification inputs, hashed IP addresses for rate limiting.
