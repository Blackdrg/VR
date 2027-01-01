# Gimik Pilot Guide (3–5 Merchants)

## 1. Pilot Dashboard Metrics
All metrics below are recorded in `QuestionLog` and surfaced in `/app`:
- **Questions**: Total shopper questions asked (`QuestionLog` count).
- **Answer rate**: `%` of questions answered without fallback (`wasFallback = false`).
- **"Don't know" rate**: `%` of questions returning the support-contact fallback (`wasFallback = true`).
- **Thumbs**: `helpfulVote = 1` (up) vs `helpfulVote = -1` (down, which also flags `FaqCache.needsReview = true`).
- **Cost per shop**: Sum of `inputTokens` / `outputTokens` priced at Gemini Flash-Lite rates per `shopId`.
- **Response time**: `latencyMs` (median and p95) per `shopId`.

## 2. On/Off Holdout Test
To measure conversion impact without bias:
- **Setup**: Toggle the widget **ON** for 7 days, then **OFF** for 7 days (or 50/50 session-level holdout via `data-gimik-holdout="50"`), keeping pricing and ad spend constant.
- **Traffic needed to trust results**: At a typical 2.5% baseline conversion rate, detecting a 20% relative lift (2.5% → 3.0%) with 80% statistical power requires **~15,000–20,000 product page sessions per arm** (or ~3,000–5,000 sessions per arm for add-to-cart rate at 8% baseline).

## 3. One-Page Merchant Onboarding Guide
1. **Install** Gimik from your Shopify Partner invite link.
2. **Sync**: Click **Sync Catalog** in `/app` (takes ~30 seconds for 100 products).
3. **Verify**: Add your support email and shipping/return/COD policies in `/app/settings`.
4. **Enable**: Turn on the **Gimik FAQ** app embed in **Online Store → Themes → Customize**.
5. **Review**: Check `/app/inbox` twice a week to approve or edit flagged answers.

## 4. Pilot Feedback Form
- Store domain: `____________________`
- Top 3 questions shoppers asked that Gimik missed: `____________________`
- Did Gimik reduce support tickets? (Yes / No / Unsure): `____`
- Would you pay for Gimik after the pilot? (Yes / No, at ₹____/mo): `____`
- Most wanted feature next (Live voice / Product page insights / Other): `____`
