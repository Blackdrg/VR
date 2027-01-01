# Agent Progress (`launch-docker` / PR #33)

1. **AI Evals**: `NEEDS_OWNER` — `GEMINI_API_KEY` and `GEMINI_EVAL_API_KEY` are not configured locally or in GitHub secrets (`tests/evals/ai.eval.test.ts` discovered, 9 tests).
2. **Shopify Dev Store**: `NEEDS_OWNER` — `shopify.app.dev-docker.toml` and `.env.shopify-dev` do not exist yet; see `docs/SHOPIFY_DEV_TEST.md`.
3. **Providers & Feature Flags**: `DONE` — Email (Mailpit) verified; Stripe, Razorpay, WooCommerce, BigCommerce, WhatsApp off-switches verified in `app/services/__tests__/provider-feature-flags.test.ts` and `app/services/__tests__/payment-gateways.server.test.ts`.
4. **Local Load Test**: `DONE` — `npm run test:stress:local` (`STRESS_MOCK_EXTERNAL=1`) passed up to 5,000 stores (concurrency 100, 230.5 RPS, 0% errors, 0 P2024, RSS 290->294 MB).
5. **Production Prep**: `DONE` — Documented in `docs/PROD_PREP.md` (env validation, URLs, scheduled jobs, external monitoring, off-server backups).
6. **Business Launch Kit**: `DONE` — Documented in `docs/BUSINESS_LAUNCH_KIT.md` (`[LAWYER]` legal drafts, `[OWNER]` store listing, screenshots, demo script, reviewer steps).
7. **Review & Merge Prep**: `DONE` — Updated `docs/REVIEW_HANDOFF.md` with stale PRs list, merge order, and rollback steps.
8. **Pilot Kit**: `DONE` — Documented in `docs/PILOT_KIT.md` (onboarding checklist, feedback form, success measures).
