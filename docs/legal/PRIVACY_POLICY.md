# Privacy Policy (Draft)

**Effective Date:** [OWNER]
**Business Name:** [OWNER]
**Address:** [OWNER]
**Support Email:** [OWNER]

## 1. Data We Collect
- **Merchant Account Data:** Store domain, owner email, platform type, and encrypted API credentials (`CREDENTIALS_ENCRYPTION_KEY`, AES-256-GCM).
- **Shopper Questions & Answers:** Questions submitted via the storefront widget or WhatsApp, with PII (emails, phone numbers) redacted before storage (`redactPii`).
- **Usage & Attribution:** Question counts, Add-to-Cart events, and order attribution metadata.

## 2. Subprocessors
- **Google Cloud / Gemini API:** AI answer generation and text embeddings.
- **PostgreSQL (pgvector):** Primary database and vector storage.
- **Upstash Redis:** Distributed rate limiting.
- **Resend:** Transactional email delivery (magic links, digests).
- **Stripe / Razorpay:** Subscription billing for standalone stores.
- **Shopify:** Embedded app hosting, billing, and catalog sync for Shopify stores.

## 3. Data Retention & GDPR Compliance
- `QuestionLog` and `AuditLog` entries are purged according to retention schedules via `/cron/retention-purge`.
- Shopify `CUSTOMERS_DATA_REQUEST`, `CUSTOMERS_REDACT`, and `SHOP_REDACT` webhooks are implemented.

[LAWYER]: Review governing law, GDPR/CCPA/DPDP applicability, and data retention windows before publication.
