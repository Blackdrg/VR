# Gimik Production Setup Guide

## Required Environment Variables
- `DATABASE_URL`: PostgreSQL connection string with `pgvector` enabled.
- `DIRECT_URL`: Direct PostgreSQL connection string (for `prisma migrate deploy`).
- `WIDGET_JWT_SECRET`: 32+ byte random secret for widget/session JWT signing.
- `WIDGET_JWT_SECRET`: 32+ byte random secret for widget session tokens.
- `CREDENTIALS_ENCRYPTION_KEY`: 32-byte hex/base64 key for AES-256-GCM credential encryption.
- `IP_HASH_SALT`: Random salt for hashing shopper IPs in rate limiting/logs.
- `CRON_SECRET`: Shared secret for `/cron/*` endpoints.
- `GEMINI_API_KEY`: Google Gemini API key.
- `GEMINI_PRIMARY_MODEL` / `GEMINI_FALLBACK_MODEL`: Optional model overrides.
- `SHOPIFY_API_KEY` / `SHOPIFY_API_SECRET` / `SHOPIFY_APP_URL`: From Shopify Partner Dashboard.
- `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`: For multi-instance rate limiting.
- `RESEND_API_KEY` (or `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`): Transactional email.
- `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` / `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET`: Optional standalone billing.

## Required URLs
- **Shopify Partner App URL**: `https://<your-domain>/`
- **Shopify App Proxy URL**: `https://<your-domain>/proxy`
- **Shopify Auth Redirect URL**: `https://<your-domain>/api/auth`
- **Health Check Endpoint**: `https://<your-domain>/health`
