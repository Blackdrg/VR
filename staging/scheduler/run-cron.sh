#!/bin/sh
set -eu

APP_URL="${SCHEDULER_APP_URL:-http://app:8080}"
SECRET="${CRON_SECRET:?CRON_SECRET must be set}"
INTERVAL="${SCHEDULER_INTERVAL_SECONDS:-300}"

ENDPOINTS="
/cron/billing-maintenance
/cron/catalog-sync
/cron/margin-watchdog
/cron/objection-digest
/cron/onboarding-emails
/cron/retention-purge
/cron/weekly-digest
"

echo "Staging cron scheduler started (interval=${INTERVAL}s, target=${APP_URL})"

while true; do
  for ep in $ENDPOINTS; do
    code=$(curl -s -o /dev/null -w "%{http_code}" -X POST \
      -H "Authorization: Bearer ${SECRET}" \
      "${APP_URL}${ep}" || echo "000")
    echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] POST ${ep} -> ${code}"
  done
  sleep "${INTERVAL}"
done
