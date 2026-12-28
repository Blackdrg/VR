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
