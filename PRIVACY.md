# Privacy Policy — Gimik AI Storefront Assistant

**Effective Date:** 2026-12-06  
**Last Updated:** 2026-12-06

Gimik AI Product FAQ ("Gimik", "we", "us") provides AI-powered product Q&A, shopping assistant widgets, and omnichannel commerce tools for online merchants on Shopify, WooCommerce, BigCommerce, and custom storefronts. This Privacy Policy explains how we collect, process, retain, and protect personal data in compliance with the EU/UK General Data Protection Regulation (GDPR), India's Digital Personal Data Protection Act, 2023 (DPDP Act), and Shopify's API Terms.

## 1. Roles Under Data Protection Law

- **For Merchants (Store Owners & Team Members):** Gimik acts as a **Data Controller / Data Fiduciary** for account, billing, and dashboard usage data.
- **For Storefront Shoppers:** Gimik acts as a **Data Processor** on behalf of the Merchant. Shoppers should direct privacy inquiries primarily to the store where they interacted with the widget, and we assist merchants in fulfilling every request.

## 2. Information We Collect

- **Merchant Data:** Store domain, catalog metadata (products, variants, policies, pages, uploaded PDFs, synced product reviews), merchant email, billing identifiers (Shopify Managed Pricing, Stripe, or Razorpay customer IDs), encrypted store credentials, and GSTIN/tax details where applicable.
- **Shopper Interaction Data:** Questions submitted in the Q&A or chat widget, selected product/variant context, helpfulness votes, anonymized Add-to-Cart/order attribution events, and—when a shopper initiates a WhatsApp conversation or verified order lookup—their WhatsApp ID and order verification inputs.
- **Technical & Security Data:** Hashed IP addresses (used strictly for rate limiting and bot prevention via Cloudflare Turnstile) and browser locale/origin headers.

## 3. Automated PII Redaction & AI Processing (Google Gemini)

- **PII Redaction:** Before shopper questions or conversation logs are persisted in our database, our `redactPii()` pipeline (`app/utils/pii-redact.server.ts`) automatically strips email addresses, phone numbers, and order identifiers.
- **AI Sub-Processor:** To generate grounded product answers and embeddings, storefront queries and relevant store catalog context are transmitted securely over TLS to **Google Cloud / Google Gemini API** (`gemini-2.5-flash-lite` and `text-embedding-004`). We configure API access so that merchant and shopper data is **not** used to train public foundation models.
- **Sub-Processors:** Google Cloud Platform (hosting, Postgres/pgvector, Cloud Tasks), Upstash Redis (rate limiting), Resend (transactional email), Cloudflare (Turnstile bot protection), and Stripe/Razorpay (payment processing).

## 4. Data Retention & Automated Deletion

- **Shopper Conversation & Attribution Logs:** Retained for **90 days** by default (configurable per merchant) and permanently deleted thereafter via our automated nightly retention job (`/cron/retention-purge`).
- **Cached Product FAQs:** Non-personal, anonymized Q&A pairs expire automatically after 14–30 days unless explicitly pinned by the merchant.
- **Store Uninstall / Redaction:** When a Shopify merchant uninstalls Gimik (`app/uninstalled`), OAuth tokens and active sessions are revoked immediately. Upon receiving Shopify's `shop/redact` webhook (or a direct deletion request from a non-Shopify merchant), all tenant data is permanently erased within 30 days, except tax/invoicing records required by Indian GST or statutory accounting law.

## 5. GDPR, Shopify Compliance & India DPDP Act Rights

- **Shopify Mandatory Webhooks:** We automatically process `customers/data_request`, `customers/redact`, and `shop/redact` webhooks in `app/routes/webhooks.compliance.tsx`.
- **Your Rights (GDPR & DPDP Act 2023):** Data principals and subjects have the right to access, correct, erase, or export their personal data, withdraw consent (including replying `STOP` on WhatsApp), and nominate or raise a grievance.

## 6. Security Measures

All stored store credentials and helpdesk tokens are encrypted at rest using **AES-256-GCM**. All webhook, proxy, and internal task traffic is verified using timing-safe HMAC signatures or OIDC tokens, and public SDK keys are restricted via per-tenant origin allowlists.

## 7. Grievance Officer & Contact

For privacy requests, data deletion, or DPDP Act grievances, contact:

- **Grievance Officer / Privacy Lead:** Gimik Privacy Team
- **Email:** `support@faq-objection-buster.app`
- **Response SLA:** We acknowledge all requests within 48 hours and resolve verified deletion requests within 30 days.
