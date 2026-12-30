# Gimik Launch Roadmap

Generated from [PROJECT_CHECKLIST_STATUS.md](../PROJECT_CHECKLIST_STATUS.md) on 2026-12-29.

---

## Phase 1: Secrets, Infrastructure & Database (Unblock Testing)
1. **Rotate & Replace Secrets (Row 43):** Replace any keys that were in the ZIP (`GEMINI_API_KEY`, `CREDENTIALS_ENCRYPTION_KEY`, `SESSION_SECRET`, Stripe/Razorpay/Shopify/Upstash/Resend keys) using `scripts/upload-secrets.ps1`.
2. **Provision Staging & Production Infra (Rows 72–74):** Provision Cloud Run + Cloud SQL (PostgreSQL with `pgvector`) + Upstash Redis, configure real HTTPS domains/app URLs, and run `npx prisma migrate deploy`.
3. **Email Deliverability (Row 134):** Configure SPF, DKIM, and DMARC for your Resend sending domain so magic-link sign-in emails arrive reliably.

## Phase 2: Automated Verification (DB, E2E, AI Evals & Load)
1. **Run Full Test Suite with Live Test DB (Rows 29, 41, 81):** Point `DATABASE_URL` to a live Postgres test instance and run `npm test` to verify all DB-dependent tests (`db-integration.test.ts`, `pending-checkout-h2.test.ts`, `payment-webhooks-lock.test.ts`, `connect-b1.test.ts`, `webhook-claim-h6.test.ts`).
2. **Run Real-Model AI Quality Evals (Rows 2, 4, 7, 11):** Set a live `GEMINI_API_KEY` and run `.github/workflows/ai-evals.yml` to verify grounding, English/Hindi/Hinglish quality, and source attribution.
3. **Fix & Pass E2E Suite (Rows 30–32, 82):** Run `npm run test:e2e` against staging to verify domain verification, settings save, and onboarding flows.
4. **Load & Margin Verification (Rows 42, 85):** Run `scripts/stress-5000-stores.ts` against staging and measure actual Gemini cost per question against plan pricing.
5. **Security & Dependency Review (Rows 47, 49, 51):** Review rate limits on all public endpoints, plan `prisma` major upgrade when ready, and schedule an independent security test.

## Phase 3: Live Storefront, Billing & Channel Testing
1. **Live Shopify Dev Store Test (Rows 12–13, 16, 22, 34, 83, 125–129):** Install on a Shopify dev store, verify product/policy sync, Theme App Extension (`extensions/faq-widget/`), Add-to-Cart, Shopify Managed Pricing billing, and clean uninstall (`app/uninstalled` + `shop/redact`).
2. **Standalone Storefront & Billing Test (Rows 15, 17, 38, 40):** Test `sdk.v1.gimik-sdk.js` on a real domain, plus Stripe/Razorpay test-mode checkout, cancellation, and GST invoicing.
3. **Mobile, Browser & Accessibility QA (Rows 18–19, 27):** Test the widget on iOS/Android browsers and verify keyboard navigation, screen-reader labels, and contrast.
4. **WhatsApp & Voice Test (Rows 23, 25–26, 84, 141):** Connect a real WhatsApp Business number, verify opt-in/opt-out, order status lookup, and voice note transcription.

## Phase 4: Legal, Business & Launch
1. **Fill Owner Inputs & Lawyer Review (Rows 52–64, 86, 138–140):** Complete all `[OWNER: ...]` placeholders in [OWNER_INPUTS.md](../OWNER_INPUTS.md) and have legal counsel review the `[LAWYER: ...]` items (India DPDP, EU GDPR, DPA, breach timelines).
2. **Clean Non-Legal Docs (Row 71):** Remove any unproven sales/handover claims from `pitch-deck.html` and `EXIT_LISTING.md` if those will be shared externally.
3. **Shopify App Store & Pilot (Rows 88–90):** Prepare listing screenshots, demo video, and test login (`SHOPIFY_REVIEW_CHECKLIST.md`), submit for review, and onboard 3–5 pilot merchants.
4. **Post-Launch ("Soon" / "Later" Backlog):** Prioritize remaining demand features (rows 24, 28, 37, 80, 99–109, 120–124, 144–149) based on pilot merchant feedback.
