# Gimik Legal & Policy Drafts (DRAFT — FOR LAWYER REVIEW)

> **IMPORTANT**: These documents are drafts prepared from the current codebase behavior and **must be reviewed by qualified legal counsel** before commercial launch.

## 1. Privacy Policy (DRAFT)
- **Data Collected**: Shop domain, merchant email, synced product catalog/policies, shopper questions & AI answers (`QuestionLog`), and anonymized/hashed IP rate-limit keys. PII in shopper questions is redacted/masked before storage (`pii-redact.server.ts`, `pii-mask.server.ts`).
- **Third-Party Processors**: Google Gemini API (AI answer generation & embeddings), PostgreSQL + `pgvector` (data storage), Upstash Redis (rate limiting), Shopify (OAuth, Admin GraphQL, App Proxy), and transactional email provider (Resend / SMTP).
- **Data Retention & Deletion**: Supports Shopify `customers/data_request`, `customers/redact`, and `shop/redact` compliance webhooks (`webhooks.compliance.tsx`), plus scheduled retention purges (`cron.retention-purge.tsx`).

## 2. Terms of Service (DRAFT)
- **Service**: Gimik provides AI-assisted product Q&A and shopping assistance for merchants.
- **AI Disclaimer**: Answers are grounded in merchant-provided catalog and policy data, labeled as AI-generated or Store-approved, and fall back to merchant support contact when unsure. Merchants remain responsible for reviewing flagged answers in `/app/inbox`.

## 3. Data Processing Agreement (DPA) (DRAFT)
- **Roles**: Merchant is Data Controller; Gimik is Data Processor.
- **Subprocessors**: Google (Gemini API), PostgreSQL hosting provider, Upstash (Redis), Shopify, Resend/SMTP.
- **Security**: AES-256-GCM encryption for stored credentials (`crypto.server.ts`), HMAC-SHA256 verification for Shopify App Proxy (`proxy-hmac.server.ts`), and tenant-scoped database queries.

## 4. Refund Policy (DRAFT)
- **Shopify Stores**: Billing is handled through Shopify Managed Pricing / App Subscriptions; refunds follow Shopify App Store billing policies.
- **Standalone Stores**: Billing is handled via Stripe or Razorpay; subscription cancellations stop future renewals at the end of the current billing cycle.

## 5. Merchant Onboarding & Operations Guide (DRAFT)
- See [PILOT_GUIDE.md](PILOT_GUIDE.md) for setup, catalog sync, policy configuration, theme embed activation, and `/app/inbox` review workflow.
