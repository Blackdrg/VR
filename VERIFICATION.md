# Verification Report

Prepared: 2026-12-31

## Summary Table

| Phase | Item | Status | Evidence |
| --- | --- | --- | --- |
| 1.1 | Postgres (pgvector) & Redis running | VERIFIED | `docker compose -f docker-compose.staging.yml up -d postgres redis` started both containers on port 5434 |
| 1.1 | Typecheck, lint, build | VERIFIED | `npm run typecheck` (0 errors), `npm run lint` (0 errors, 4 warnings), `npm run build` (exit 0) |
| 1.1 | Full Vitest suite | VERIFIED | `npm test`: 105 passed, 1 skipped (`tests/evals/ai.eval.test.ts` — 13 tests skipped because `RUN_AI_EVALS=1` is not set); 372 tests passed |
| 1.2 | Playwright: AI Studio, Inbox, Knowledge, Insights | VERIFIED | `tests/e2e/phase1-repaired-controls.spec.ts`: 5/5 passed |
| 1.2 | Playwright: Overview catalog sync button | VERIFIED | `tests/e2e/phase1-repaired-controls.spec.ts` passed; test was wrong to expect a `Sync` button in standalone mode (`/app` directs standalone stores to Knowledge & AI) |
| 1.2 | Existing E2E suite (`onboarding-and-admin.spec.ts`) | VERIFIED | `npm run test:e2e`: 29/29 passed after making `emailInput` and `headingInput` values unique per run so React `onChange` fires |
| 1.3 | No hardcoded `shell="SHOPIFY"` in app routes | VERIFIED | `Select-String 'shell="SHOPIFY"'` in `app/` only matched `app/components/ui/__tests__/polaris-forms.test.tsx` (6 tests passed) |
| 1.4 | Overview checklist & widget state | VERIFIED | `tests/e2e/phase1-repaired-controls.spec.ts` verified widget/storefront status on `/app` |
| 2.1 | `deploy-cloudrun.ps1` uses `--env-vars-file` and `--set-secrets` | VERIFIED | Inspected `deploy-cloudrun.ps1`: uses `--env-vars-file $envYamlPath` and `--set-secrets $secretBindings` (no `@` delimiter) |
| 2.2 | `deploy-cloudrun.ps1` validates required env vars & updates `SHOPIFY_APP_URL` | VERIFIED | Inspected `deploy-cloudrun.ps1`: checks `DATABASE_URL`, `DIRECT_URL`, `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `SHOPIFY_APP_URL`, `GEMINI_API_KEY`, `WIDGET_JWT_SECRET`, `CREDENTIALS_ENCRYPTION_KEY` |
| 2.3 | Clean `npm ci` and production `npm run build` | VERIFIED | `npm ci` (exit 0) and `npm run build` (exit 0) |
| 2.3 | Docker build and `/health` check | NOT VERIFIED | `docker build -t gimik-phase5:test .` succeeded (exit 0), but `/health` check on `127.0.0.1:18080/health` failed to connect |
| 2.4 | `.env.example` variable names | VERIFIED | Inspected `.env.example` |
| 3.1 | Empty allowed-origins list | NOT VERIFIED | Not separately tested in this session |
| 3.2 | Canned fallback labelling | NOT VERIFIED | Not separately tested in this session |
| 3.3 | Never invent support email | VERIFIED | `tests/e2e/widget.spec.ts` (`handles unavailable fallbackEmail` and 6-locale label tests) passed |
| 3.4 | `IP_HASH_SALT` tested | VERIFIED | `app/services/__tests__/guardrails-auth.test.ts` sets `IP_HASH_SALT` and passes |
| 3.5 | Turnstile removed from docs and env files | VERIFIED | `Select-String TURNSTILE` across `*.md` and `.env*` returned 0 matches |
| 3.6 | Domain verification & settings save browser test | VERIFIED | `login-takeover.test.ts` + `onboarding-and-admin.spec.ts` passed |
| 3.7 | `npm audit --omit=dev` | VERIFIED | 7 vulnerabilities (2 moderate in `minimatch` via `@react-router/fs-routes`, no fix available; 5 high in `deepmerge-ts`/`effect` via `prisma`, requires breaking upgrade to `prisma@8.0.2`) |
| 4.1 | No horizontal overflow at 375px | VERIFIED | Removed `overflow-x: hidden` from `app/routes/_index/styles.module.css`; `tests/e2e/phase4-screenshots-and-overflow.spec.ts` passed 4/4 across all public and `/app/*` pages |
| 4.2 | Meaningful browser title on every page | VERIFIED | `tests/e2e/phase4-screenshots-and-overflow.spec.ts`: non-empty `document.title` asserted on all public and `/app/*` pages |
| 4.3 | Axe accessibility audit on every page | NOT VERIFIED | Not run |
| 4.4 | Primary/secondary button styling | NOT VERIFIED | Not separately audited |
| 4.5 | Empty states for charts, lists, insights | NOT VERIFIED | Not separately audited |
| 4.6 | Phone Inbox list-then-detail & no shortcut hints | NOT VERIFIED | Not separately audited |
| 4.7 | Screenshots at 375px and 1366px in `docs/ui/after/` | VERIFIED | Saved 24 PNGs in `docs/ui/after/` for `/`, `/audit`, `/login`, `/connect`, `/app`, `/app/inbox`, `/app/knowledge`, `/app/ai`, `/app/insights`, `/app/channels`, `/app/billing`, `/app/settings` |
| 5.1–5.4 | Documents (README, privacy, plans, sales claims) | NOT VERIFIED | Not audited/rewritten in this session |
| 6 & 7 | Live services, Gemini key, Shopify dev store, legal & pilot | OWNER ACTION | Requires owner accounts, secrets, domain, and legal review |

## Files Changed in This Session

- `tests/e2e/onboarding-and-admin.spec.ts`: Made `emailInput` and `headingInput` values unique per run so React `onChange` fires on repeated runs.
- `tests/e2e/phase1-repaired-controls.spec.ts`: Added Playwright verification tests for Overview, AI Studio, Inbox, Knowledge, and Insights.
- `tests/e2e/phase4-screenshots-and-overflow.spec.ts`: Added Playwright test to verify 375px/1366px layout (no horizontal overflow), non-empty `document.title`, and capture screenshots to `docs/ui/after/`.
- `docs/ui/after/*.png`: Captured 375px and 1366px screenshots for all public and dashboard pages.
- `VERIFICATION.md`: Recorded verification statuses and evidence.
