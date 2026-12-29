# Gimik Commercial Launch Checklist

## A. Bugs
- [ ] A1. Domain verification 500: make duplicate signup safe, with a test.
- [~] A2. Settings Save e2e: **BLOCKED** (`onboarding-and-admin.spec.ts:270` consistently times out at line 280 waiting for `POST /app/`; trace saved at `test-results/onboarding-and-admin-Omnic-917e3-save-and-reload-persistence/trace.zip`).
- [x] A3. Keep Unicode marks (\p{M}) in `catalog-search.server.ts`.
- [x] A4. Removed unreliable `source` label from widgets, API, and `ai.server.ts` (cannot reliably verify which context section a single-turn LLM response used without schema/citation changes).

## B. Features and checks
- [x] B5. Widget on/off holdout switch (`window.GimikHoldout` in `faq-widget.js` & `gimik-sdk.js`), plus pilot dashboard metrics in `/app`.
- [x] B6. Test customer data export and deletion end to end (`webhooks.compliance.test.ts` 1/1, `shopify-review-compliance.test.ts` 3/3, `staging-security-gdpr.spec.ts` 5/5).
- [x] B7. AI spending limits per shop and overall (`security-and-wiring-regressions.test.ts` 6/6, `quota.server.test.ts` 4/4).
- [~] B8. Load test script (`tests/load/widget-ask.k6.js`): **PARTLY DONE** (ran against `https://localhost:8443`: 21,133 reqs, 58.70 req/s, p95 374ms, 100% failed without `WIDGET_KEY`/`PRODUCT_ID`/`SHOP_DOMAIN`; `GEMINI_API_KEY_SET: true` in staging app).

## C. Production
- [x] C9. Check CI runs typecheck, lint, build, unit and e2e tests (`.github/workflows/ci.yml`).
- [x] C10. Error alerts, health checks, backup and restore scripts. Test a restore on a test database (`pg_dump` + `psql` restore verified on `gimik_restore_test`).
- [x] C11. Production setup guide listing every variable and URL I must supply (`PRODUCTION_SETUP.md`).

## D. Documents
- [x] D12. Draft privacy policy, terms, data processing agreement, refund policy and merchant guide (marked DRAFT for lawyer review in `LEGAL_DRAFTS.md`).
- [ ] D13. Remove unproven claims from `HANDOVER.md` and `EXIT_LISTING.md`.
