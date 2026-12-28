# Production Preparation Checklist (No Resources Created)

## 1. Environment Variables & URLs
- Validate required production variables before deploy using `npm run preflight` (`scripts/preflight-check.ts`).
- Ensure `ALLOW_DEV_LOGIN=false`, `NODE_ENV=production`, and `APP_URL` / `SHOPIFY_APP_URL` use the canonical HTTPS production domain.
- Keep `BACKUP_ENCRYPTION_KEY`, `SESSION_SECRET`, `SHOPIFY_API_SECRET`, and `GEMINI_API_KEY` in Cloud Secret Manager (never in git).

## 2. Scheduled Jobs
- **In-app crons**: `cron.billing-maintenance`, `cron.catalog-sync`, `cron.margin-watchdog`, `cron.objection-digest`, `cron.onboarding-emails`, `cron.retention-purge`, `cron.weekly-digest` (triggered via Cloud Scheduler with `CRON_SECRET`).
- **Monitoring**: `scripts/monitor.ts --daemon-tick` defaults to `MONITOR_INTERVAL_SECONDS=60` (every 1 minute).
- **Backups**: `backup` service defaults to `BACKUP_INTERVAL_SECONDS=86400` (daily) with 7-day retention.

## 3. External Monitoring
- Configure an external uptime check (Cloud Monitoring / UptimeRobot / Better Stack) against `https://<prod-domain>/health` so alerts still fire if the entire host is down.

## 4. Off-Server Backup Plan
- Ship encrypted `.sql.enc` dumps to an off-server bucket (e.g., GCS bucket with object versioning and lifecycle retention) and test quarterly restores per `docs/RESTORE_RUNBOOK.md`.
