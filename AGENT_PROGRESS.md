# AGENT_PROGRESS

## Status Legend
- `TODO`: Not started
- `IN_PROGRESS`: Currently being worked on
- `DONE`: Task check + GATE passed, committed
- `NOT_A_BUG`: Verified not a bug with test evidence
- `STUCK`: Failed after 3 approaches; will revisit
- `BLOCKED_OWNER`: Requires owner action (domain, account, key, store, approval)

## Tasks

| ID | Status | Attempts | Evidence | Notes |
|----|--------|----------|----------|-------|
| T00 | IN_PROGRESS | 0 | | Baseline setup, git check, npm ci, prisma generate/migrate, GATE, e2e |
| T01 | DONE | 1 | `npx vitest run app/routes/__tests__/connect.test.ts` (3/3 passed) | Fixed `/sdk/sdk/v1/gimik-sdk.js` -> `/sdk/v1/gimik-sdk.js` in `app/routes/connect.tsx` |
| T02 | TODO | 0 | | `app/routes/app.settings.tsx`: state binding, dirty tracking, save/discard, e2e |
| T03 | TODO | 0 | | `app/routes/app.channels.tsx`: state binding, submit all widget fields |
| T04 | TODO | 0 | | `npm run test:e2e` default port 4173 |
| T05 | TODO | 0 | | Stop caching price/stock/discount/delivery (en,hi,ar,fr,de,es) + purge script |
| T06 | DONE | 1 | `npx vitest run app/routes/__tests__/connect.test.ts` (4/4 passed) | Deferred Tenant/Shop/trial/key creation until email magic link + DNS TXT/`.well-known` domain proof |
| T07 | DONE | 1 | `npx vitest run app/services/__tests__/ssrf-protection.test.ts` (21/21 passed) | Exported `safeFetchPublicUrl` with `httpsOnly` + redirect recheck; verified localhost, 169.254.169.254, private IPv4/IPv6 |
| T08 | DONE | 2 | `npx vitest run app/routes/__tests__/webhooks.compliance.test.ts` (5/5 passed); all 3 CI checks passed (`7e3cba9`) | Implemented `CUSTOMERS_DATA_REQUEST` export, owner-only list/download, overdue banner on app open (`app/routes/app.tsx`), and e2e + failure tests |
| T09 | DONE | 1 | `npx vitest run app/routes/__tests__/webhooks.compliance.test.ts` (3/3 passed) | Added `buildCustomerIdentifierVariants` normalizing `+91`, `91`, spaced phones, and email casing |
| T10 | DONE | 1 | `npx vitest run app/routes/__tests__/webhooks.app_subscriptions.update.test.ts` (4/4 passed) | Confirmed active subscriptions with Shopify GraphQL before pausing on non-ACTIVE events |
| T11 | DONE | 1 | `npx vitest run app/routes/__tests__/webhooks.app_subscriptions.update.test.ts` (4/4 passed) | Mapped Pro/Growth/Enterprise explicitly; unknown names log alert and return null |
| T12 | DONE | 1 | `terraform -chdir=infra fmt -check main.tf; terraform -chdir=infra validate` (Success!) | Removed duplicate `CLOUD_TASKS_PROJECT` and `CLOUD_TASKS_LOCATION` in `infra/main.tf` |
| T13 | DONE | 1 | `terraform -chdir=infra validate` (Success!) | Set `cloudflare_proxied` default `"true"` and `SHOPIFY_APP_URL` fallback when `cloud_run_url` is empty |
| T14 | BLOCKED_OWNER | 1 | `shopify.app.toml:5` (`application_url`) and `shopify.app.toml:14` (`[app_proxy].url`) | Needs live domain from owner; do not invent a domain |
| T15 | DONE | 1 | `npx vitest run app/services/__tests__/scopes-consistency.test.ts` (1/1 passed) | Unified `read_products,write_products,read_orders,read_legal_policies,read_content` across `shopify.app.toml`, `infra/main.tf`, `.env.example` |
| T16 | DONE | 1 | `.github/workflows/ci.yml` committed | Runs GATE, migrations, and e2e tests on empty pgvector DB |
| T17 | DONE | 1 | Removed `TURNSTILE_SECRET_KEY=` from `.env.example` | Left real `.env*` files untouched |
| T18 | IN_PROGRESS | 1 | `SaveBar` + `FieldError` committed in `app.ai.tsx` and `app.knowledge.tsx`; `typecheck` passed | Awaiting e2e verification with DB |
| T19 | IN_PROGRESS | 1 | `node scripts/check-no-inline-hex.mjs` = 0 (down from 627); committed per screen | Screenshots at 375px/1280px awaiting DB/e2e |
| T20 | DONE | 1 | `npm audit --omit=dev`: 7 vulns (2 moderate `minimatch` via `@react-router/fs-routes` no fix; 5 high `deepmerge-ts`/`effect` via `prisma` requiring major `prisma@8.0.1` upgrade) | No non-breaking fixes available; documented per rule 7 |
| T21 | TODO | 0 | | Update `docs/ROADMAP.md`, handover, listing, deployment docs |
| T22 | TODO | 0 | | Build Docker image, run, verify `/health` 200 and `/auth/dev-login` 404 |
| T23 | TODO | 0 | | Dry-run tenant backfill and PII redaction scripts on seeded test data |
| T24 | TODO | 0 | | Run AI evals if Gemini key available, else BLOCKED_OWNER |
| T25 | DONE | 1 | Added owner pre-launch steps (`rotate-encryption-key.ts`, `shopify.app.toml`, Cloudflare rule, live install test) to `docs/LAUNCH_RUNBOOK.md` | |

### T19 Follow-Up (Deferred — NOT Done)
- Inline hex violations reduced to `0` (`node scripts/check-no-inline-hex.mjs`).
- Remaining per screen (buttons, banners, and form fields in Shopify mode + 375px/1280px screenshots):
  - `app/routes/app.settings.tsx` (primary button converted; 5 buttons + form fields remain)
  - `app/routes/app.ai.tsx` (header converted; buttons, banners, form fields remain)
  - `app/routes/app._index.tsx`, `app/routes/app.channels.tsx`, `app/routes/app.inbox.tsx`, `app/routes/app.insights.tsx`, `app/routes/app.knowledge.tsx`
