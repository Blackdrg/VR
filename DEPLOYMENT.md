# Production Deployment Runbook — Gimik AI Product FAQ

> **Prerequisites:** `gcloud`, `terraform`, `docker` (or Cloud Build), and `@shopify/cli` authenticated on your workstation, with your GCP project set (`gcloud config set project <YOUR_GCP_PROJECT_ID>`).

## 1. Provision Supabase PostgreSQL, `pgvector`, and `pg_trgm`

1. In Supabase Dashboard, create a project in **South Asia (Mumbai — `ap-south-1`)** to keep latency under 10 ms to GCP `asia-south1`.
2. Open **SQL Editor → New Query** and enable both extensions required by Prisma HNSW and trigram indexes:
   ```sql
   CREATE EXTENSION IF NOT EXISTS vector;
   CREATE EXTENSION IF NOT EXISTS pg_trgm;
   ```
3. Click **Connect** and copy both IPv4-compatible Shared Pooler (Supavisor) URLs (`aws-0-ap-south-1.pooler.supabase.com`), percent-encoding any special characters in the password (`@` → `%40`, `#` → `%23`):
   - `DATABASE_URL` (Transaction pooler, port `6543`, with `?pgbouncer=true&connection_limit=5&sslmode=require`):
     `postgresql://postgres.<PROJECT_REF>:<PASSWORD>@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=5&sslmode=require`
   - `DIRECT_URL` (Session pooler, port `5432`, for Prisma CLI migrations over IPv4):
     `postgresql://postgres.<PROJECT_REF>:<PASSWORD>@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require`

## 2. Populate `.env.production` and Upload to GCP Secret Manager

Do **not** commit `.env.production` to Git.

1. Generate fresh cryptographic production secrets:
   ```powershell
   node -e "const c=require('crypto'); ['CREDENTIALS_ENCRYPTION_KEY','WIDGET_JWT_SECRET','IP_HASH_SALT','CRON_SECRET'].forEach(k=>console.log(k+'='+c.randomBytes(32).toString('hex')))"
   ```
2. Create `.env.production` with the 20 Secret Manager entries mapped in `scripts/upload-secrets.ps1` and `infra/main.tf`:
   - **Database:** `DATABASE_URL`, `DIRECT_URL`
   - **AI & Security:** `GEMINI_API_KEY`, `CREDENTIALS_ENCRYPTION_KEY`, `WIDGET_JWT_SECRET`, `IP_HASH_SALT`, `CRON_SECRET`
   - **Shopify:** `SHOPIFY_API_SECRET`
   - **Services & Billing:** `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `RESEND_API_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `ERROR_WEBHOOK_URL`
3. Upload all secrets to GCP Secret Manager:
   ```powershell
   .\scripts\upload-secrets.ps1
   gcloud secrets list --format="table(name,createTime)"
   ```

## 3. Build and Push the Production Container Image

Create the Artifact Registry repository (first time only), then build and push the 2-stage `node:22-slim` image:

```powershell
$PROJECT_ID = gcloud config get-value project
$IMAGE = "asia-south1-docker.pkg.dev/$PROJECT_ID/gimik/gimik-api:v1"

gcloud artifacts repositories create gimik --repository-format=docker --location=asia-south1
gcloud builds submit --tag $IMAGE .
```

## 4. Provision Infrastructure with Terraform

Creates Cloud Run v2 (`gimik-api`), migration job (`gimik-db-migrate`), 3 Cloud Tasks queues, 6 Cloud Scheduler jobs, and Cloud Monitoring alerts:

```powershell
cd infra
terraform init
terraform validate
terraform plan -var="project_id=$PROJECT_ID" -var="image_uri=$IMAGE" -var="shopify_api_key=<YOUR_SHOPIFY_API_KEY>" -out=tfplan
terraform apply tfplan

$SERVICE_URL = gcloud run services describe gimik-api --region=asia-south1 --format="value(status.url)"
Write-Output $SERVICE_URL
```

## 5. Run the Cloud Run Database Migration Job and Verify Health

1. Execute the `gimik-db-migrate` Cloud Run job (`prisma migrate deploy`) and wait for completion:
   ```powershell
   gcloud run jobs execute gimik-db-migrate --region=asia-south1 --wait
   ```
2. Update `SHOPIFY_APP_URL` and `CLOUD_RUN_URL` on the Cloud Run service:
   ```powershell
   gcloud run services update gimik-api --region=asia-south1 --update-env-vars="SHOPIFY_APP_URL=$SERVICE_URL,CLOUD_RUN_URL=$SERVICE_URL"
   ```
3. Verify DB connectivity and container readiness:
   ```powershell
   curl.exe -i "$SERVICE_URL/health"
   ```

## 6. Update `shopify.app.toml` and Run `shopify app deploy`

1. Update `shopify.app.toml` with `$SERVICE_URL`:
   - `application_url = "https://<your-cloud-run-url>"`
   - `[auth] redirect_urls = ["https://<your-cloud-run-url>/auth/callback", "https://<your-cloud-run-url>/auth/shopify/callback", "https://<your-cloud-run-url>/api/auth/callback"]`
   - `[app_proxy] url = "https://<your-cloud-run-url>/proxy"`
2. Deploy webhooks, App Proxy, and Theme App Extensions:
   ```powershell
   cd ..
   shopify app config use
   shopify app deploy
   ```

---

## 7. Post-Deployment Verification & Sanity Checks

- [ ] `GET $SERVICE_URL/health` returns `200 {"ok":true}`
- [ ] `GET $SERVICE_URL/privacy`, `/terms`, `/support` return `200`
- [ ] `GET $SERVICE_URL/connect` renders and generates a `pk_live_...` key
- [ ] `GET $SERVICE_URL/demo.html?key=<pk_live_...>` mounts the Shadow DOM widget
- [ ] Cloud Scheduler OIDC: Force-run `cron-catalog-sync` in GCP Cloud Scheduler and verify `200 OK`
- [ ] External Webhooks: Point Stripe, Razorpay, and Meta WhatsApp to `$SERVICE_URL/webhooks/stripe`, `$SERVICE_URL/webhooks/razorpay`, and `$SERVICE_URL/webhooks/whatsapp`

See [INCIDENT_RUNBOOK.md](./INCIDENT_RUNBOOK.md) for PgBouncer/Cloud SQL connection math, staged 10% canary traffic shifting, `<15s` rollback commands, DLQ inspection & `scripts/replay-dlq.ts` replay, and pre-launch degraded-mode drills.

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
| AI & Bot Guard | | Secret Manager | Cloudflare Turnstile server-side verification key |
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

---

## 10. Day 1–2 Cutover Checklist & Production Sizing Guards

1. **DNS & Email First (Parallel TLS/SPF Propagation):**
   - Verify Resend sending domain (`SPF` / `DKIM`) before enabling `/cron/onboarding-emails` and `/cron/weekly-digest`.
   - Point custom API domain to Cloudflare / Cloud Run so TLS certificates provision while running Terraform.
   - **Cloudflare Cache Rule:** Cache `/sdk/v1/gimik-sdk.js` (`Cache-Control: public, max-age=3600, stale-while-revalidate=86400`) at the edge. Do **not** edge-cache `/api/v1/widget/config` without a custom cache key on `x-gimik-key` + `Origin`; the app already serves it with `Cache-Control: private, max-age=15` + `Vary: Origin, X-Gimik-Key` and a 20s Upstash Redis read-through cache.
2. **Supabase `ap-south-1` Sizing & PITR:**
   - Use **Supabase Pro + PITR add-on** and at least **Small compute (2 GB RAM)** so 768-dim `pgvector` HNSW indexes stay resident in RAM at 150 req/s.
   - Verify Supavisor `default_pool_size = 30` and active `vector` + `pg_trgm` extensions.
3. **GCP `asia-south1` Provisioning:**
   - Run `scripts/upload-secrets.ps1` → `terraform apply` in `infra/` → `gimik-db-migrate` → `gimik-api` → verify `GET /health` returns `200`.
4. **Shopify Cutover:**
   - Submit **Protected Customer Data (PCD)** declaration for `read_orders` in Partner Dashboard.
   - Replace `https://your-app-domain.com/proxy` in `shopify.app.toml` with the live domain and run `npx shopify app deploy`.
5. **Staging Verification (Two-Pass k6 + AI Evals):**
   - Run `RUN_AI_EVALS=1 npx vitest run tests/evals/`.
   - Pass 1 (Cloud Run + Supavisor pooler stress): `k6 run -e CACHE_HIT_RATIO=0.90 tests/load/widget-ask.k6.js`.
   - Pass 2 (Gemini RPM-capped live LLM stress): `k6 run -e CACHE_HIT_RATIO=0.70 -e PEAK_RPS=<your_gemini_rpm_safe_rps> tests/load/widget-ask.k6.js`.


## Cloudflare Origin Secret Rule
When `CLOUDFLARE_PROXIED=true`, `getClientIp()` only trusts `cf-connecting-ip` if the request includes `x-cloudflare-origin-secret` matching `CLOUDFLARE_ORIGIN_SECRET`.
In Cloudflare Dashboard → **Rules → Transform Rules → Modify Request Header**:
- **When incoming requests match:** All incoming requests (or hostname equals your custom domain)
- **Set static header:** `x-cloudflare-origin-secret` = `<value of CLOUDFLARE_ORIGIN_SECRET>`

## CI Verification & Untested Scope
- **Verified in CI (`ci.yml` & `deploy.yml`)**: `prisma migrate deploy` on pgvector Postgres, `typecheck`, `lint`, unit + DB integration tests, `build`, 15/15 Playwright e2e tests, and Docker `/health` (`200`) / `/auth/dev-login` (`404`).
- **Still Untested**: Live Shopify install test and AI evals (requires `GEMINI_API_KEY`).
