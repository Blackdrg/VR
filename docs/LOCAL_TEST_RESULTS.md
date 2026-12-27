# Local Live Test Results (Staging Docker Stack)

**Branch:** `launch-docker`
**Environment:** `docker-compose.staging.yml` + `.env.staging.example` (Caddy HTTPS at `https://localhost:8443`, Postgres+pgvector on `5434`, Redis HTTP, Mailpit, WordPress+WooCommerce, Mock APIs).

| Case | Result | Evidence |
|------|--------|----------|
| Typecheck (`npm run typecheck`) | **passed** | 0 errors |
| Lint (`npm run lint`) | **passed** | 0 errors |
| Production Build (`npm run build`) | **passed** | Built client & server bundles |
| Full Unit & DB Suite (`npm test`) | **passed** | **93/93 test files passed (333/333 tests)** |
| HTTPS Healthcheck (`/health`) | **passed** | `https://localhost:8443/health` -> `200` |
| All 7 `/cron/*` endpoints | **passed** | Scheduler container logged `200` for all 7 endpoints |
| Standalone Signup E2E (`/connect` -> Mailpit -> domain verify -> `/app`) | **passed** | `tests/e2e/staging-https.spec.ts` (5/5 passed over `https://localhost:8443`) |
| Widget E2E (`tests/e2e/widget.spec.ts`) | **passed** | 8/8 passed over `https://localhost:8443` |
| Landing E2E (`tests/e2e/landing.spec.ts`) | **passed** | 2/2 passed over `https://localhost:8443` |
| Admin `dev-login` E2E (`onboarding-and-admin.spec.ts`) | **passed** | 2/2 passed in test-mode instance (`NODE_ENV=test`, `DEV_AUTH_BYPASS=1`) |
| H2 Parallel First-Time Checkouts (`PendingCheckout`) | **passed (MOCK ONLY gateways)** | `pending-checkout-h2.test.ts` (2/2 passed): 5 parallel Stripe & Razorpay checkouts make 1 provider call |
| H6 Atomic Webhook Claim (`withWebhookClaim`) | **passed** | `webhook-claim-h6.test.ts` (2/2) & `webhook-dedup-h6.test.ts` (1/1): 5 parallel deliveries run handler once |
| Backup & Restore (`pg_dump` / `pg_restore`) | **passed** | Restored into `gimik_restore_verify` and dropped cleanly |
| Real Gemini AI Evals (`GEMINI_API_KEY`) | **not run (NEEDS_OWNER)** | No real `GEMINI_API_KEY` in staging env (MOCK ONLY) |
