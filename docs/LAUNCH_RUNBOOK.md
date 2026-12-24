# Gimik AI — Launch Runbook

## 1. Required Environment Variables (Names Only)
- **Database:** `DATABASE_URL`, `DIRECT_URL`
- **Shopify:** `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `SHOPIFY_APP_URL`, `SCOPES`, `SHOPIFY_APP_HANDLE`
- **AI & Search:** `GEMINI_API_KEY`, `GEMINI_PRIMARY_MODEL`, `GEMINI_FALLBACK_MODEL`
- **Security & Auth:** `SESSION_SECRET`, `WIDGET_JWT_SECRET`, `CREDENTIALS_ENCRYPTION_KEY`, `IP_HASH_SALT`, `CRON_SECRET`, `CLOUDFLARE_ORIGIN_SECRET`
- **Rate Limiting & Email:** `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `RESEND_API_KEY`
- **Billing (Standalone):** `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- **Proxy:** `CLOUDFLARE_PROXIED` (`true` in production)

## 2. Manual Pre-Launch Steps (In Order)
1. **Run Prisma Migrations:**
   ```bash
   npx prisma migrate deploy
   ```
2. **Run One-Time Data Backfill & PII Redaction Scripts:**
   ```bash
   npx tsx scripts/backfill-shopify-tenants.ts
   npx tsx scripts/redact-faq-cache-pii.ts
   ```
3. **Configure Cloudflare Transform Rule:**
   In Cloudflare Dashboard → **Rules → Transform Rules → Modify Request Header**, set static header `x-cloudflare-origin-secret` to the value of `CLOUDFLARE_ORIGIN_SECRET`.
4. **Verify Secrets in GCP Secret Manager:**
   Run `scripts/preflight-check.ps1` (or `scripts/preflight-check.ts`).

## 3. Post-Deploy Verification
1. `GET /health` returns HTTP `200`.
2. Install on a Shopify dev store, verify `Tenant` is created & linked, `gimik_faq.publishable_key` and `gimik_faq.api_base` metafields are written, and widget renders.
3. Verify `GET /auth/dev-login` returns HTTP `404` in production.

## 4. Rollback (< 15 seconds)
```bash
gcloud run services update-traffic gimik-api --region=asia-south1 --to-revisions="PREVIOUS_REV=100"
```
