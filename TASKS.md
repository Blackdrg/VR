# Gimik Commercial Launch Checklist

## A. Bugs
- [ ] A1. Domain verification 500: make duplicate signup safe, with a test.
- [ ] A2. Settings Save e2e: find the cause and fix it.
- [x] A3. Keep Unicode marks (\p{M}) in `catalog-search.server.ts`.
- [x] A4. Test that source labels match the content actually used (`ai.server.test.ts` 9/9 passed).

## B. Features and checks
- [ ] B5. Widget on/off holdout switch, then pilot dashboard.
- [ ] B6. Test customer data export and deletion end to end.
- [ ] B7. AI spending limits per shop and overall.
- [ ] B8. Load test script using the mock AI only; report speed and errors.

## C. Production
- [ ] C9. Check CI runs typecheck, lint, build, unit and e2e tests.
- [ ] C10. Error alerts, health checks, backup and restore scripts. Test a restore on a test database.
- [x] C11. Production setup guide listing every variable and URL I must supply (`PRODUCTION_SETUP.md`).

## D. Documents
- [x] D12. Draft privacy policy, terms, data processing agreement, refund policy and merchant guide (marked DRAFT for lawyer review in `LEGAL_DRAFTS.md`).
- [ ] D13. Remove unproven claims from `HANDOVER.md` and `EXIT_LISTING.md`.
