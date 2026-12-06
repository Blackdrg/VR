# Production Pooling, Canary Rollout & Incident Runbook

## 1. PgBouncer, Cloud SQL & Prisma Connection Pooling

Serverless Cloud Run containers scale horizontally during traffic spikes. Explicit pool bounds ensure autoscaling never exhausts Postgres `max_connections` or triggers `P2024` / `too many clients` outages.

### Connection Math for Cloud Run

| Layer | Recommended Setting | Why |
|---|---|---|
| Cloud Run | `--max-instances=20 --concurrency=80` | Caps peak containers to 20 (1,600 concurrent HTTP requests). |
| Prisma Client | `connection_limit=5&pool_timeout=15` | 20 containers × 5 = max 100 client connections to the pooler. |
| PgBouncer / Pooler | `pool_mode=transaction`, `default_pool_size=30`, `max_client_conn=300` | Multiplexes 100+ serverless clients onto 30 real Postgres backends. |
| Postgres (`db-custom-2-7680`+) | `max_connections=100` | Leaves ~60 slots for migrations, backups, and admin; preserves pgvector HNSW RAM. |

### Prisma Dual-URL Configuration

`prisma/schema.prisma` splits pooled runtime queries (`DATABASE_URL`) from direct migration advisory locks (`DIRECT_URL`):

```env
# Runtime Cloud Run Service (Transaction Pooler)
DATABASE_URL="postgresql://gimik_app:PASS@10.0.0.5:6432/gimik_prod?pgbouncer=true&connection_limit=5&pool_timeout=15&connect_timeout=10"

# Cloud Run Migration Job ONLY (Direct Postgres)
DIRECT_URL="postgresql://gimik_app:PASS@10.0.0.5:5432/gimik_prod?sslmode=require"
```

### Safe pgvector `SET LOCAL` Under Transaction Pooling

In `app/services/cache.server.ts`, semantic lookup wraps `SET LOCAL hnsw.iterative_scan = strict_order` inside `prisma.$transaction(...)` so it is strictly scoped to a single transaction and never bleeds across tenants under PgBouncer transaction pooling.

### Cloud Run Service Flags

```bash
gcloud run deploy gimik-api \
  --region=asia-south1 \
  --image="$IMAGE" \
  --min-instances=1 \
  --max-instances=20 \
  --concurrency=80 \
  --cpu=2 \
  --memory=1Gi \
  --timeout=60 \
  --set-secrets="DATABASE_URL=gimik-db-pooled-url:latest"
```

Keep `--min-instances=1` in production so the first shopper after an idle period never hits a cold start that trips `gimik-sdk.js`'s 4,000ms outage timeout.

---

## 2. Staged Canary Rollout (Zero-Downtime Traffic Shifting)

After the Cloud Run migration job succeeds and the tagged revision passes `/health`:

1. **Shift 10% traffic to canary** and monitor Sentry + Cloud Logging for 15 minutes:
   ```bash
   gcloud run services update-traffic gimik-api \
     --region=asia-south1 \
     --to-tags="sha-NEWSHA=10"
   ```
2. **Check canary vitals before scaling up:**
   - 5xx error rate `< 0.2%`
   - `/proxy/ask` and `/api/v1/widget/ask` p95 latency `< 1,200ms` (cache hits `< 120ms`)
   - Zero `P2024` (Prisma pool timeout) or `401`/`403` webhook spikes
3. **Promote to 100%:**
   ```bash
   gcloud run services update-traffic gimik-api \
     --region=asia-south1 \
     --to-latest
   ```

---

## 3. Instant Rollback (Under 15 Seconds)

All Prisma migrations must follow expand-and-contract (never dropping columns in the same release) so the previous revision remains compatible with the migrated schema:

```bash
# 1. List recent revisions
gcloud run revisions list --service=gimik-api --region=asia-south1 --limit=5

# 2. Shift 100% traffic back to the last known good revision
gcloud run services update-traffic gimik-api \
  --region=asia-south1 \
  --to-revisions="gimik-api-00042-abc=100"
```

---

## 4. Dead-Letter Queue (DLQ) Inspection & Replay

When `ERROR_WEBHOOK_URL` / Slack alerts on `DeadLetterJob` entries:

### Inspect Unresolved Failures

```sql
SELECT id, "queueName", "tenantId", error, attempts, "createdAt"
FROM "DeadLetterJob"
WHERE "resolvedAt" IS NULL
ORDER BY "createdAt" DESC
LIMIT 25;
```

### Replay Fixed Jobs Safely

```bash
npx tsx scripts/replay-dlq.ts webhooks-realtime
```

(Omit the queue argument to replay up to 100 unresolved jobs across all queues via `scripts/replay-dlq.ts`.)

---

## 5. Gemini API Outage & Degraded-Mode Drill

Verify these three behaviours on staging before launch:

| Failure Scenario | Expected System Behaviour | Verification Test |
|---|---|---|
| Gemini returns `429` or `503` | L1/L2 `FaqCache` keeps serving in `< 100ms`. Uncached queries time out at `5,000ms`, log via `logError("gemini_generate_failed", ...)`, and return `200 OK` with the merchant's support-email fallback (never a raw `500`). | Temporarily point `GEMINI_API_KEY` to an invalid key on staging and ask 1 cached + 1 uncached question. |
| Cloud Run / DB unreachable | `gimik-sdk.js` aborts `/api/v1/widget/config` at `4,000ms` and removes `<gimik-widget>` cleanly with zero console errors or layout shift. | Throttle `/api/v1/widget/config` to a `5s` delay in Chrome DevTools Network tab and confirm clean removal. |
| Upstash Redis unreachable | `ratelimit.server.ts` times out at `1,500ms`, logs `logWarn("ratelimit_redis_fallback", ...)`, and falls back automatically to the in-memory sliding window limiter (never blocks legitimate shoppers on Redis timeouts). | Block Upstash host in staging env and confirm `/proxy/ask` still responds `200 OK`. |
