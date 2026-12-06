# Security Policy — Gimik AI Product FAQ

## 1. Supported Versions

Security updates are applied to the `main` branch and deployed container images.

## 2. Reporting a Vulnerability

If you discover a security or privacy vulnerability, **do not open a public issue**. Report it privately to the maintainers at `security@faq-objection-buster.app` (or your configured `SUPPORT_EMAIL`) with:
- A description of the vulnerability and potential impact
- Steps to reproduce or a minimal proof of concept
- Affected routes, files, or configuration

We aim to acknowledge reports within **48 hours** and provide a remediation timeline within **5 business days**.

---

## 3. Implemented Security Controls

### Secrets & Key Isolation
- **Zero private keys in client bundles:** `GEMINI_API_KEY`, `SHOPIFY_API_SECRET`, `CREDENTIALS_ENCRYPTION_KEY`, `DATABASE_URL`, `DIRECT_URL`, `CRON_SECRET`, `RESEND_API_KEY`, `WHATSAPP_APP_SECRET`, and `UPSTASH_REDIS_REST_TOKEN` are accessed strictly inside server-only modules (`*.server.ts`) and React Router `loader`/`action` functions.
- **Publishable vs. Secret keys:** Only `SHOPIFY_API_KEY` (public OAuth client ID) and `pk_live_...` (publishable storefront SDK key) are exposed to browsers, and `pk_live_...` is gated by per-tenant `allowedOrigins` CORS validation.

### Credential Encryption at Rest
- Third-party store credentials (WooCommerce consumer key/secret, BigCommerce access tokens, WhatsApp tokens) are encrypted using **AES-256-GCM** (`iv:tag:ciphertext`) in `app/utils/crypto.server.ts` before persistence in `StoreConnection.credentialsEnc`.
- Placeholder secrets (`your_api_secret_here`, `your_encryption_key_here`) are explicitly rejected.
- Set a dedicated 32+ byte `CREDENTIALS_ENCRYPTION_KEY` in production so credential encryption is decoupled from `SHOPIFY_API_SECRET`.

### Request Authentication & Signature Verification
- **Shopify Admin Routes (`/app/*`):** Protected by `@shopify/shopify-app-react-router` session token verification (`authenticate.admin(request)`).
- **Shopify App Proxy (`/proxy/ask`, `/proxy/config`):** Verified via HMAC-SHA256 signature (`verifyAppProxyHmac`) with `crypto.timingSafeEqual`.
- **Shopify Webhooks (`/webhooks/*`):** Verified via `authenticate.webhook(request)` and deduplicated via `ProcessedWebhook` (`X-Shopify-Webhook-Id`).
- **WooCommerce Webhooks (`/webhooks/woocommerce`):** Verified via Base64 HMAC-SHA256 (`x-wc-webhook-signature`) against per-connection `webhookSecret`.
- **WhatsApp Webhooks (`/webhooks/whatsapp`):** Verified via `x-hub-signature-256` HMAC-SHA256 (`WHATSAPP_APP_SECRET`) and `WHATSAPP_VERIFY_TOKEN`.
- **Cron Endpoints (`/cron/weekly-digest`, `/cron/objection-digest`):** Protected by `Authorization: Bearer <CRON_SECRET>` using `crypto.timingSafeEqual`.
- **Multi-Tenant Isolation:** Agent conversations (`Conversation`) are scoped by `tenantId` on every lookup to prevent cross-tenant IDOR access.

### Abuse Prevention & Browser Hardening
- **Rate Limiting:** Sliding-window IP rate limiting (`10 req/min` default) via Upstash Redis REST when configured (`UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`), falling back to bounded in-memory buckets.
- **Security Headers (`app/entry.server.tsx`):** `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and Shopify `Content-Security-Policy` `frame-ancestors`.
- **XSS / URL Protections:** Shadow DOM widget and storefront widget render text via `textContent` (never unescaped HTML) and validate `checkoutUrl` protocols (`https://` / `http://`) before rendering links.
