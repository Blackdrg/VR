# Postgres Backup & Restore Runbook

## 1. Create Backup (Staging / Production)
```bash
docker compose -f docker-compose.staging.yml exec -T postgres \
  pg_dump -U gimik -d gimik_staging --format=custom > backup_$(date +%Y%m%d_%H%M%S).dump
```

## 2. Restore into Separate Database & Verify Row Counts
```bash
docker compose -f docker-compose.staging.yml exec -T postgres \
  createdb -U gimik gimik_restore_verify

docker compose -f docker-compose.staging.yml exec -T postgres \
  pg_restore -U gimik -d gimik_restore_verify --no-owner < backup_YYYYMMDD_HHMMSS.dump

docker compose -f docker-compose.staging.yml exec -T postgres \
  psql -U gimik -d gimik_restore_verify -c "SELECT count(*) FROM \"Shop\"; SELECT count(*) FROM \"Tenant\";"
```
