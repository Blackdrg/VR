# Staging Environment Setup Guide

This guide sets up a **completely isolated staging environment** for testing `faq-objection-buster` without touching production infrastructure, production databases, or the production `shopify.app.toml`.

> **Legend:** Steps marked **[Owner Only]** require your GCP, database, or Shopify Partner credentials and cannot be run by an automated agent.

---

## 1. Isolated GCP Project & Cloud Run Service **[Owner Only]**

1. Create a dedicated GCP project (e.g., `gimik-faq-staging`) with billing enabled.
2. Enable required APIs:
   ```bash
   gcloud services enable run.googleapis.com sqladmin.googleapis.com secretmanager.googleapis.com cloudtasks.googleapis.com --project=gimik-faq-staging
   ```
   *(Unverified against live GCP; command syntax is standard `gcloud` CLI.)*
3. Deploy a staging Cloud Run service from this repository's `Dockerfile` (or via `gcloud run deploy`) to obtain your staging Cloud Run URL (e.g., `https://gimik-faq-staging-xxxx.run.app`).
   - Do **not** run `terraform apply` against the production `infra/` state. If using Terraform, use a separate state/workspace and separate `project_id`.

---

## 2. Isolated Postgres + pgvector Database **[Owner Only]**

1. Provision a separate Postgres instance with the `vector` (`pgvector`) extension enabled (e.g., Cloud SQL or Supabase staging project).
2. Set both connection strings (names verified against `.env.example` and `prisma/schema.prisma`):
   - `DATABASE_URL`: pooled runtime URL (e.g. `?pgbouncer=true&connection_limit=5&pool_timeout=15&connect_timeout=10`)
   - `DIRECT_URL`: direct connection URL for migrations (`?sslmode=require`)
3. Ensure `pgvector` is enabled on the staging database (`CREATE EXTENSION IF NOT EXISTS vector;`), then run migrations (`npm run setup` is verified in `package.json` as `prisma migrate deploy`):
   ```bash
   npx prisma migrate deploy
   ```

---

## 3. Staging Secrets & Environment Variables

Generate **fresh, staging-only** secrets (never reuse production values). Variable names below are verified against `.env.example` and `.github/workflows/ci.yml`:

| Variable | Purpose | Source / Notes |
|----------|---------|----------------|
| `DATABASE_URL` | Pooled Postgres runtime URL | Staging DB **[Owner Only]** |
| `DIRECT_URL` | Direct Postgres URL for migrations | Staging DB **[Owner Only]** |
| `SHOPIFY_API_KEY` | Staging Shopify app Client ID | Shopify Partner Dashboard **[Owner Only]** |
| `SHOPIFY_API_SECRET` | Staging Shopify app Client Secret | Shopify Partner Dashboard **[Owner Only]** |
| `SHOPIFY_APP_URL` | Staging Cloud Run URL or staging domain | `https://<staging-url>` |
| `SHOPIFY_APP_HANDLE` | Staging app handle | e.g. `faq-objection-buster-staging` |
| `SCOPES` | OAuth scopes | `read_products,write_products,read_orders,read_legal_policies,read_content` |
| `GEMINI_API_KEY` | Gemini API key (staging/test quota) | Google AI Studio **[Owner Only]** |
| `WIDGET_JWT_SECRET` | Signs widget session JWTs | `openssl rand -hex 32` |
| `CREDENTIALS_ENCRYPTION_KEY` | 32-byte AES-256-GCM key for stored credentials | `openssl rand -hex 32` |
| `CRON_SECRET` | Authenticates `/cron/*` endpoints | `openssl rand -hex 32` |
| `REQUIRE_WIDGET_SESSION_TOKEN` | Enforce widget JWT | `true` |
| `CLOUDFLARE_PROXIED` | Set `false` if using raw Cloud Run URL | `false` |
| `CLOUD_TASKS_ENABLED` | Set `false` unless staging Cloud Tasks queue exists | `false` |

> **Note:** `.github/workflows/ci.yml` also sets `SESSION_SECRET` and `IP_HASH_SALT` for CI; these are not listed in `.env.example` (unverified whether required in staging runtime if defaults exist).

---

## 4. Separate Shopify Test App & Development Store **[Owner Only]**

Keep production `shopify.app.toml` untouched by using a separate config file:

1. In the **Shopify Partner Dashboard**, create a new **Test / Staging App** (separate `client_id` and `client_secret`) and a **Development Store**.
2. Copy `shopify.app.toml` to `shopify.app.staging.toml` (do not commit secrets).
3. Update `shopify.app.staging.toml`:
   - `client_id` = staging Shopify app Client ID
   - `name` = `"Gimik AI Product FAQ (Staging)"`
   - `application_url` = your staging `SHOPIFY_APP_URL`
   - `[app_proxy].url` = `"https://<your-staging-domain>/proxy"`
4. Link and deploy the staging config using `package.json` scripts (`npm run config:use`, `npm run deploy`):
   ```bash
   npx shopify app config use shopify.app.staging.toml
   npx shopify app deploy --config shopify.app.staging.toml
   ```
   *(Unverified against live Shopify CLI; `config:use` and `deploy` scripts exist in `package.json`.)*

---

## 5. Scheduled Jobs (Cron) & Verification

1. Hit `GET https://<staging-url>/health` and confirm HTTP `200`.
2. Confirm `GET https://<staging-url>/auth/dev-login` returns HTTP `404` in production/staging build mode.
3. Verify all 7 scheduled cron endpoints (authenticated with `Authorization: Bearer <CRON_SECRET>`):
   - `POST /cron/billing-maintenance`
   - `POST /cron/catalog-sync`
   - `POST /cron/margin-watchdog`
   - `POST /cron/objection-digest`
   - `POST /cron/onboarding-emails`
   - `POST /cron/retention-purge`
   - `POST /cron/weekly-digest`
4. Proceed to `docs/INSTALL_TEST.md` on the development store.
