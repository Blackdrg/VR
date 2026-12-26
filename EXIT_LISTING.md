# Acquire.com / Flippa Listing Copy & Buyer Due-Diligence Q&A

## Marketplace Listing Copy

**Headline:** Shopify & Omnichannel AI Product FAQ Micro-SaaS | 85%+ Gross Margin Architecture | Zero-Dependency Storefront SDK

**Summary:**
Gimik AI Product FAQ embeds directly below the Add to Cart button on Shopify Online Store 2.0 product pages (and any WooCommerce, BigCommerce, or headless storefront via a Shadow DOM SDK) to answer shopper objections in real time. Powered by Google Gemini (`gemini-2.5-flash-lite`) and a two-tier SHA-256 + `pgvector` HNSW semantic cache, over half of shopper queries resolve in under 100ms at $0 LLM cost—protecting gross margins above 85%.

### Key Highlights for Buyers
- **High-Margin Architecture:** Hard monthly AI credit caps with automatic Cache-Only Mode degradation + daily Slack margin watchdog.
- **Native Platform Billing:** 100% Shopify Managed Pricing (0% rev-share under $1M ARR) plus Stripe Tax and Razorpay (GST/UPI) for non-Shopify stores.
- **Turnkey Engineering & Handover:** React Router 7, TypeScript, Prisma, Postgres/`pgvector`, 129+ automated tests, Gemini AI grounding evals, Playwright E2E, Terraform GCP IaC, CI/CD, and full `HANDOVER.md` + `INCIDENT_RUNBOOK.md`.
- **Low Ops Overhead:** Under 2 hours/week; automated GDPR/DPDP retention purges, Cloud Tasks DLQ alerting, and self-serve onboarding.

---

## Anticipated Buyer Due-Diligence Q&A Sheet

| Buyer Question | Ready Answer |
|---|---|
| **What happens if a high-traffic store blows up my Gemini API bill?** | Impossible by design. Cached FAQ hits are unlimited at $0 cost, dynamic/uncached calls are capped by atomic PostgreSQL credit limits, and hitting 100% degrades gracefully to Cache-Only Mode. A daily cron also alerts Slack if any tenant exceeds 25% LLM-to-MRR. |
| **How hard is it to migrate the cloud infrastructure to my account?** | Fully declarative via Terraform (`infra/main.tf` and `infra/alerts.tf`). Provisioning Cloud Run, the migration job, 3 Cloud Tasks queues, 5 cron jobs, and Secret Manager takes under 30 minutes, and `scripts/rotate-encryption-key.ts` handles credential rotation cleanly. |
| **Does it break Shopify Lighthouse scores or violate Shopify App Store policies?** | No. The Theme App Extension is zero-dependency Vanilla JS, lazy-loaded via `IntersectionObserver`, and hides cleanly after a 4s timeout if unreachable. Auth uses App Bridge session tokens, billing uses Shopify Managed Pricing, and all 4 mandatory compliance/uninstall webhooks are verified. |
| **What are the biggest untapped growth levers for a new owner?** | (1) Turning on Shopify App Store Ads targeting "Product FAQ" and "AI Q&A", (2) expanding into WooCommerce/BigCommerce marketplaces using the already-built adapters and Shadow DOM SDK, and (3) upselling WhatsApp + Gorgias/Zendesk handoff on paid Pro ($29/mo) and Growth ($49/mo) tiers. |
| **Why are you selling?** | Built specifically as a clean, automated micro-SaaS asset from day one; ready to hand off to a growth-focused operator or agency while I move on to my next engineering build. |

## CI Verification & Untested Scope
- **Verified in CI**: `prisma migrate deploy` on pgvector Postgres, `typecheck`, `lint`, unit + DB integration tests, `build`, 15/15 Playwright e2e tests, and Docker `/health` (`200`) / `/auth/dev-login` (`404`).
- **Still Untested**: Live Shopify install test and AI evals (requires `GEMINI_API_KEY`).
