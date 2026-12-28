# Business Launch Kit

- **Owner / Founder / Creator**: Daksh Mehta

## 1. Legal Drafts `[LAWYER]`
- **Privacy Policy**: `[LAWYER]` Review `app/routes/privacy.tsx` for GDPR/CCPA compliance, data retention windows (`AuditLog` purge, `SHOP_REDACT`, `CUSTOMERS_REDACT`), and subprocessor disclosures (Google Gemini, Postgres/Cloud SQL, Redis, Resend/SMTP).
- **Terms of Service**: `[LAWYER]` Review `app/routes/terms.tsx` for SaaS liability limits, AI accuracy disclaimers, and billing/refund terms.

## 2. Shopify App Store Listing `[OWNER]`
- **App Name**: `[OWNER]` Gimik — AI Product FAQ & Objection Buster
- **Tagline**: `[OWNER]` Answer shopper product questions instantly from your store catalog.
- **Pricing**: Pro & Growth plans (no Free tier; Managed Pricing for Shopify).
- **Screenshots Checklist**:
  1. Embedded `/app` dashboard with grounded Q&A metrics
  2. Storefront widget answering a product question with AI / Store-approved label
  3. `/app/knowledge` FAQ pinning & PDF upload
  4. `/app/channels` & `/app/settings`

## 3. Demo Script & Reviewer Steps `[OWNER]`
- **Demo Store**: `[OWNER]` Provide a Shopify dev/demo store URL and storefront password.
- **Reviewer Steps**:
  1. Install app via Partner Dashboard test link.
  2. Enable Theme App Extension on product page.
  3. Ask a grounded product question -> verify answer + label.
  4. Pin an answer in `/app/knowledge` -> verify Store-approved label.
  5. Test billing upgrade/decline/cancel with Shopify test charges.
