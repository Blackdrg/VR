# Review Handoff (`launch-docker` / PR #33)

## Risky Changes
- **Docker & Staging Stack**: Added `monitor` and `backup` services to `docker-compose.staging.yml` with `restart: unless-stopped` and production default intervals (`60s` monitor, `86400s` backup).
- **Monitoring & Backups**: Added `scripts/monitor.ts` (uses `node:http`/`node:https` for `/health` and `node:net` for SMTP) and `scripts/db-backup.ts` (AES-256-GCM encryption + retention).
- **E2E Security**: Added forged `X-Forwarded-Host` test in `tests/e2e/staging-https.spec.ts`.

## Migrations
- `PendingCheckout` table and existing Prisma migrations are applied via `prisma migrate deploy` in the `migrate` service.

## How to Run Tests
```bash
# Typecheck, lint, build
npm run typecheck
npm run lint
npm run build

# Unit & DB integration tests (with Postgres on localhost:5434)
DATABASE_URL="postgresql://gimik:gimik_staging_pass@localhost:5434/gimik_staging" npm test

# Staging HTTPS E2E (with Docker stack up on https://localhost:8443)
PLAYWRIGHT_BASE_URL="https://localhost:8443" npx playwright test tests/e2e/staging-https.spec.ts
```

## What Is Unverified
- **AI Prompt & Guardrail Evals**: `NEEDS_OWNER` — `GEMINI_API_KEY` is not set locally or in PR #33 CI secrets.
- **Live Shopify Development Store**: Requires owner Partner Dashboard credentials and temporary HTTPS tunnel (see `docs/SHOPIFY_DEV_TEST.md`).

## Stale / Open PRs (Do Not Close)
- **PR #32** (`feat/t19-polaris-screens`): Polaris/Standalone UI primitives — deferred (Polaris not hard-mandated for standard App Store submission).
- **PR #31** (`fix/deferred-subscription-checks`): Superseded/overlapping with `launch-docker` retention-purge fixes.
- **PR #28** (`launch-fixes`): Base launch readiness fixes (`T01-T25`), already integrated into `launch-docker`.
- **Dependabot PRs (#1, #2, #4, #5, #7, #8, #10, #12, #13, #18, #19, #20, #21, #23, #26, #27)**: Dependency bumps; evaluate after PR #33 merges.

## Merge Order & Rollback Steps
1. **Merge Order**:
   - First, merge **PR #33 (`launch-docker`)** into **`launch-fixes`**.
   - Second, merge **PR #28 (`launch-fixes`)** into **`main`** (which triggers production deployment), only after `GEMINI_API_KEY` / `GEMINI_EVAL_API_KEY` evals pass twice and the Shopify dev store checklist passes.
2. **Rollback Steps**:
   - Revert the merge commit on `main` (`git revert -m 1 <merge-sha>`) and redeploy previous Cloud Run revision (`gcloud run services update-traffic --to-revisions=<prev>=100`).
   - If a DB migration must be rolled back, restore from the latest encrypted backup per `docs/RESTORE_RUNBOOK.md`.
