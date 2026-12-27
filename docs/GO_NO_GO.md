# Gimik AI — Launch Readiness (GO / NO-GO)

**Status: NO-GO FOR COMMERCIAL LAUNCH** (Local staging & unit/DB tests verified; real Shopify, real payments, and real Gemini AI answers are unverified / MOCK ONLY).

## 1. Task Status & Evidence
| ID | Status | Evidence |
|----|--------|----------|
| Phase 1: Local Staging Stack | DONE | `docker-compose.staging.yml`, `.env.staging.example`, `staging/`, Mailpit SMTP, Caddy HTTPS (`200` on `/health`), 7/7 cron `200` |
| B1: Standalone Signup Persistence | DONE | `connect.tsx`, `auth.magic.tsx`, `PendingSignup` table, `connect-b1.test.ts` (1/1), `staging-https.spec.ts` (3/3 over HTTPS) |
| B2: Magic Link Origin Trust | DONE | `auth-context.server.ts`, `trusted-origin.test.ts` (2/2) |
| B3: Block `needsReview` Replies | DONE | `cache.server.ts`, `api.v1.widget.config.tsx`, `proxy.config.tsx`, `needs-review.test.ts` (1/1) |
| B4: Gemini Model Update | DONE (MOCK ONLY) | Moved defaults to `gemini-3.5-flash-lite` / `gemini-3.8-flash` + `assertSupportedGeminiModel`; `ai-models-b4.test.ts` (3/3) |
| B5: Deployment Readiness & CI | DONE | `validateProductionEnv()`, `validateStagingOverrides()`, `.github/workflows/ci.yml` |
| H1: Stripe Status Mapping | DONE | `webhooks.stripe.tsx`, `webhooks.stripe.test.ts` (2/2) |
| H2: Plan Change Updates Existing Sub | DONE | `payment-gateways.server.ts`, `payment-gateways-h2.test.ts` (2/2) |
| H3+H4: Storefront SSRF & Audit | DONE | `woocommerce.adapter.ts`, `shopify.adapter.ts`, `handoff.server.ts`, `fetch-ssrf-audit.test.ts` (1/1) |
| H5+H7: Merchant Approval & Multilingual Cache Bypass | DONE | `cache.server.ts`, `dynamic-cache-h5-h7.test.ts` (3/3) |
| H6: Webhook Dedup After Success | DONE | `webhook-dedup.server.ts`, `webhook-dedup-h6.test.ts` (1/1) |
| Phase 4: Trial Period Unification | DONE | Unified Stripe `trial_period_days` to `14` (flagged for owner) |
| Phase 5: Legal Drafts & Backup Runbook | DONE | `docs/legal/PRIVACY_POLICY.md`, `docs/legal/TERMS_OF_SERVICE.md`, `docs/BACKUP_RUNBOOK.md` |
| Phase 6: Real Gemini AI Evals | NEEDS_OWNER | Requires real `GEMINI_API_KEY` |

## 2. Verification Breakdown
- **Verified Locally:** Docker Compose staging stack, Postgres+pgvector migrations, Caddy HTTPS, Mailpit SMTP, 7/7 cron endpoints, unit & DB integration tests.
- **MOCK ONLY:** Gemini API, Stripe API, Razorpay API, WhatsApp Graph API, Shopify Admin GraphQL.
- **Unverified:** Live Shopify Partner app install, live Stripe/Razorpay webhooks, live Gemini API evals, legal review.

## 3. Owner Steps Before Commercial Launch
1. **Domain & Hosting:** Provision production domain, TLS, Postgres (pgvector), and Redis; set `SHOPIFY_APP_URL` and `DATABASE_URL`.
2. **Shopify Partner App:** Update `shopify.app.toml` with live URLs and run `shopify app deploy`.
3. **Gemini API Key:** Create a Google AI Studio / Vertex AI key, set `GEMINI_API_KEY`, and run live evals.
4. **Email Provider:** Configure `EMAIL_TRANSPORT=resend` and `RESEND_API_KEY` with a verified sending domain.
5. **Payment Accounts:** Configure live `STRIPE_*` and `RAZORPAY_*` keys and webhook secrets.
6. **Legal Review:** Fill `[OWNER]` placeholders and have counsel review `[LAWYER]` sections in `docs/legal/`.
