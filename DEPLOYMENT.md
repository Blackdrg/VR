# Production Deployment Runbook — Gimik AI Product FAQ

## 1. Prerequisites

1. **PostgreSQL with `pgvector`** (e.g., Supabase):
   - `DATABASE_URL`: Use the **Transaction Pooler** URL (port `6543` with `?pgbouncer=true&connection_limit=5`) for runtime container scaling.
   - `DIRECT_URL`: Use the **Direct** connection URL (port `5432`) for `prisma migrate deploy`.
2. **Google Gemini API Key:** `GEMINI_API_KEY` from Google AI Studio / Vertex AI.
3. **Shopify Partner App:** `SHOPIFY_API_KEY` and `SHOPIFY_API_SECRET`.
4. **Encryption Key:** Generate a 32-byte random hex key for `CREDENTIALS_ENCRYPTION_KEY`:
   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
5. **Distributed Rate Limiting (Recommended for multi-instance scaling):**
   - `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`.
6. **Cron Secret (Required if enabling scheduled digests):**
   - `CRON_SECRET`: Random 32-byte token used as `Authorization: Bearer <CRON_SECRET>`.

---

## 2. Configure `.env`

Copy `.env.example` to `.env` and fill in all required values (no placeholders):

```bash
cp .env.example .env
```

Verify Docker builds cleanly locally:

```powershell
docker build -t gimik-ai-faq:verify .
```

---

## 3. Deploy to Google Cloud Run

Run the 2-pass deployment script from `faq-objection-buster/`:

```powershell
./deploy-cloudrun.ps1 -ServiceName gimik-ai-faq -Region us-central1
```

This script:
1. Validates `.env` has no missing or placeholder secrets.
2. Runs `npx prisma migrate deploy` against `DIRECT_URL`.
3. Builds and deploys the multi-stage `Dockerfile` to Cloud Run (`--port 3000`).
4. Sets `SHOPIFY_APP_URL` to the assigned Cloud Run HTTPS URL.

> **High-Traffic Tuning:** For zero cold starts under real-time traffic spikes (1,000–5,000+ concurrent requests), update `--min-instances 0` to `--min-instances 1` (or `2`) and ensure `DATABASE_URL` uses Supabase's Transaction Pooler (`:6543`).

---

## 4. Configure Shopify Partners & App Proxy

1. Update `shopify.app.toml` with your live Cloud Run URL:
   - `application_url = "https://<your-cloud-run-url>"`
   - `[app_proxy].url = "https://<your-cloud-run-url>/proxy"`
   - `[auth].redirect_urls = ["https://<your-cloud-run-url>/auth/callback"]`
2. Deploy Shopify app configuration:
   ```powershell
   npx shopify app deploy
   ```

---

## 5. Configure Scheduled Jobs (Optional)

In Google Cloud Scheduler (or any cron runner), configure `POST` requests with `Authorization: Bearer <CRON_SECRET>`:
- Weekly Merchant Digest: `POST https://<your-cloud-run-url>/cron/weekly-digest`
- Nightly Objection Graph: `POST https://<your-cloud-run-url>/cron/objection-digest`

---

## 6. Post-Deployment Verification Checklist

- [ ] `GET https://<your-cloud-run-url>/health` returns `200 {"ok":true}`
- [ ] `GET https://<your-cloud-run-url>/privacy`, `/terms`, `/support` return `200`
- [ ] `GET https://<your-cloud-run-url>/connect` renders and generates a `pk_live_...` key
- [ ] `GET https://<your-cloud-run-url>/demo.html?key=<pk_live_...>` mounts the Shadow DOM widget
- [ ] Security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy`) are present on responses

---

## 7. Pooling, Canary Rollout & Incident Runbook

See [INCIDENT_RUNBOOK.md](./INCIDENT_RUNBOOK.md) for PgBouncer/Cloud SQL connection math, staged 10% canary traffic shifting, <15s rollback commands, DLQ inspection & `scripts/replay-dlq.ts` replay, and pre-launch degraded-mode drills.

---

## 8. Environment Variables & GCP Secret Manager Setup

Never bake secrets into Docker images or commit `.env` to GitHub. Store sensitive credentials in Google Cloud Secret Manager and pass non-sensitive configuration as plain Cloud Run environment variables.

| Category | Variable Name | Store In | Purpose |
|---|---|---|---|
| Database | `DATABASE_URL` | Secret Manager | Pooled PgBouncer URL (`pgbouncer=true&connection_limit=5`) for web service |
| Database | `DIRECT_URL` | Secret Manager | Direct Postgres port `5432` URL for Cloud Run Migration Job only |
| Encryption & Auth | `CREDENTIALS_ENCRYPTION_KEY` | Secret Manager | 32-byte hex key for `crypto.server.ts` AES-256-GCM credential encryption |
| Encryption & Auth | `WIDGET_JWT_SECRET` | Secret Manager | HS256 signing secret for 30-min widget session JWTs |
| Encryption & Auth | `IP_HASH_SALT` | Secret Manager | Rotating salt for hashing shopper IPs in widget JWTs |
| Encryption & Auth | `CRON_SECRET` | Secret Manager | Bearer token for `/cron/*` Cloud Scheduler routes |
| AI & Bot Guard | `GEMINI_API_KEY` | Secret Manager | Google Gemini API key (`gemini-2.5-flash-lite` + embeddings) |
| AI & Bot Guard | `TURNSTILE_SECRET_KEY` | Secret Manager | Cloudflare Turnstile server-side verification key |
| Shopify | `SHOPIFY_API_KEY` | Cloud Run Env | Public Shopify Partner App Client ID |
| Shopify | `SHOPIFY_API_SECRET` | Secret Manager | Verifies Shopify OAuth, App Bridge JWTs, and webhook HMACs |
| Billing & Tax | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Secret Manager | Stripe Checkout, Billing Portal, and webhook signature verification |
| Billing & Tax | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Secret Manager | Razorpay Subscriptions (Cards/UPI/Global) and webhook HMACs |
| Billing & Tax | `SELLER_GST_STATE_CODE`, `SELLER_LUT_ARN` | Cloud Run Env | Indian GST intra/inter-state split (`03` for Punjab) and export LUT ARN |
| Channels & Email | `RESEND_API_KEY` | Secret Manager | Magic links, quota/dunning alerts, and weekly merchant digests |
| Channels & Email | `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` | Secret Manager | Meta `x-hub-signature-256` verification and webhook handshake |
| Infra & Ops | `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Secret Manager | Distributed sliding-window rate limiting |
| Infra & Ops | `CLOUD_TASKS_PROJECT`, `CLOUD_TASKS_LOCATION`, `CLOUD_TASKS_SERVICE_URL`, `CLOUD_TASKS_INVOKER_SA` | Cloud Run Env | Cloud Tasks enqueue target and OIDC verification |
| Infra & Ops | `ERROR_WEBHOOK_URL` | Secret Manager | Error/DLQ alerts and margin watchdog notifications |

### Secret Manager Provisioning & Cloud Run Binding

```bash
# 1. Grant the Cloud Run runtime service account read-only access to secrets
gcloud projects add-iam-policy-binding "$GCP_PROJECT_ID" \
  --member="serviceAccount:gimik-runtime@${GCP_PROJECT_ID}.iam.gserviceaccount.com" \
  --role="roles/secretmanager.secretAccessor"

# 2. Create a secret (repeat for each Secret Manager row above)
printf '%s' "your-secret-value" | gcloud secrets create gimik-gemini-api-key --data-file=-

# 3. Bind secrets to Cloud Run (mounts latest version on every revision)
gcloud run services update gimik-api \
  --region=asia-south1 \
  --service-account="gimik-runtime@${GCP_PROJECT_ID}.iam.gserviceaccount.com" \
  --set-env-vars="NODE_ENV=production,GCP_REGION=asia-south1,SELLER_GST_STATE_CODE=03" \
  --set-secrets="DATABASE_URL=gimik-db-pooled-url:latest,GEMINI_API_KEY=gimik-gemini-api-key:latest,CREDENTIALS_ENCRYPTION_KEY=gimik-enc-key:latest,WIDGET_JWT_SECRET=gimik-widget-jwt:latest,SHOPIFY_API_SECRET=gimik-shopify-secret:latest"
```

---

## 9. Final Pre-Launch Go-Live Command Sequence

1. **Set shell variables & authenticate GCP:**
   ```bash
   export GCP_PROJECT_ID="your-gcp-project-id"
   export GCP_REGION="asia-south1"
   export IMAGE="${GCP_REGION}-docker.pkg.dev/${GCP_PROJECT_ID}/gimik-docker/gimik-api:$(git rev-parse --short HEAD)"
   gcloud config set project "$GCP_PROJECT_ID"
   gcloud auth configure-docker "${GCP_REGION}-docker.pkg.dev" --quiet
   ```
2. **Build & push 2-stage production Docker image:**
   ```bash
   docker build -t "$IMAGE" .
   docker push "$IMAGE"
   ```
3. **Create Secret Manager containers first, then populate secret versions:**
   ```bash
   cd infra
   terraform init
   terraform apply -target=google_secret_manager_secret.secrets \
     -var="project_id=${GCP_PROJECT_ID}" -var="image_uri=${IMAGE}" -var="shopify_api_key=${SHOPIFY_API_KEY}"
   # Repeat `gcloud secrets versions add <secret_id> --data-file=-` for each secret in local.all_secret_ids
   ```
4. **Provision Cloud Run, Cloud Tasks queues, Cloud Scheduler crons & Slack alerts:**
   ```bash
   terraform apply \
     -var="project_id=${GCP_PROJECT_ID}" \
     -var="image_uri=${IMAGE}" \
     -var="shopify_api_key=${SHOPIFY_API_KEY}" \
     -var="slack_channel_name=#gimik-alerts" \
     -var="slack_auth_token=${SLACK_BOT_TOKEN}"
   cd ..
   ```
5. **Run Prisma migrations, smoke-test `/health`, and deploy Shopify app config:**
   ```bash
   gcloud run jobs execute gimik-db-migrate --region="$GCP_REGION" --wait
   export LIVE_URL=$(gcloud run services describe gimik-api --region="$GCP_REGION" --format="value(status.url)")
   curl -fsS "${LIVE_URL}/health"
   shopify app deploy
   ```
