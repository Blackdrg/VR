# Database Backup & Restore Runbook

## Overview
- Backups are encrypted at rest using AES-256-GCM (`scripts/db-backup.ts`).
- Encryption keys are **never** stored in git; provide `BACKUP_ENCRYPTION_KEY` via environment or secret manager.
- Retention defaults to `BACKUP_RETENTION_DAYS=7`.
- Failed backups automatically send `[ALERT] Database backup failed` to the configured SMTP/Mailpit endpoint.

## Creating a Backup
```bash
BACKUP_ENCRYPTION_KEY="<your-secret-key>" npx tsx -e "import { runBackup } from './scripts/db-backup'; runBackup(process.env.BACKUP_ENCRYPTION_KEY!).then(console.log)"
```

## Restoring into a Separate Database
1. Identify the latest `.sql.enc` file in `backups/`.
2. Run restore into a target database (e.g. `gimik_restore_test`):
```bash
BACKUP_ENCRYPTION_KEY="<your-secret-key>" npx tsx -e "import { restoreBackup } from './scripts/db-backup'; restoreBackup('backups/<file>.sql.enc', process.env.BACKUP_ENCRYPTION_KEY!, 'gimik_restore_test')"
```
3. Verify row counts per table match the source database and test application read access before switching traffic.
