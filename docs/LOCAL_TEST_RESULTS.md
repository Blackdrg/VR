# Local Live Test Results (Staging Docker Stack)

**Environment:** `docker-compose.staging.yml` + `.env.staging.example` (HTTPS via Caddy at `https://localhost:8443`, Postgres+pgvector on `5434`, Redis HTTP, Mailpit, WordPress+WooCommerce, Mock APIs).

| Case | Result | Evidence |
|------|--------|----------|
| HTTPS Healthcheck (`/health`) | PASS | `https://localhost:8443/health` returned `200` via Caddy |
| All 7 `/cron/*` endpoints | PASS | Scheduler container logged `200` for all 7 endpoints |
| Database Integration Tests | PASS | `db-integration.test.ts` (7/7 passed against staging Postgres) |
| B1 Standalone Signup Persistence | PASS | `connect-b1.test.ts` (1/1 passed) |
| B2 Trusted Origin (X-Forwarded-Host) | PASS | `trusted-origin.test.ts` (2/2 passed) |
| B3 `needsReview` Blocking | PASS | `needs-review.test.ts` (1/1 passed) |
| H1 Stripe Status Mapping | PASS | `webhooks.stripe.test.ts` (2/2 passed) |
| H2 Subscription Plan Change | PASS | `payment-gateways-h2.test.ts` (2/2 passed) |
| H3+H4 SSRF Audit & Storefront Adapters | PASS | `fetch-ssrf-audit.test.ts` (1/1 passed) |
| H5+H7 Dynamic Price/Stock & Merchant Approval | PASS | `dynamic-cache-h5-h7.test.ts` (3/3 passed) |
| H6 Webhook Deduplication After Success | PASS | `webhook-dedup-h6.test.ts` (1/1 passed) |
| Real Gemini AI Evals (`GEMINI_API_KEY`) | NEEDS_OWNER | No real `GEMINI_API_KEY` in staging env (MOCK ONLY) |
