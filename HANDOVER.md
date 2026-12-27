# Gimik AI Product FAQ — Technical & Operational Handover

## 1. Executive Summary
Gimik is a multi-tenant, AI-powered pre-purchase Q&A and omnichannel shopping assistant built for Shopify (via Online Store 2.0 Theme App Extension) and portable to WooCommerce, BigCommerce, and custom storefronts via a zero-dependency Shadow DOM SDK.

* **Core Stack:** React Router 7, TypeScript, Prisma ORM, PostgreSQL + `pgvector`, Google Gemini (`gemini-2.5-flash-lite` & embeddings), Upstash Redis, Resend.
* **Infrastructure:** Google Cloud Run (2-stage Docker, min-1 instance), Cloud Tasks (3 isolated queues), Cloud Scheduler, Secret Manager, Terraform IaC (`infra/`).
* **Billing:** Native Shopify Managed Pricing (0% Shopify rev-share under $1M ARR via Small Developer Plan), plus Stripe & Razorpay for standalone storefronts.
* **Weekly Maintenance Effort:** Less than 2 hours/week (automated retention crons, DLQ Slack alerts, self-serve onboarding, and cache-only quota protection).

---

## 2. Repository Map
| Path | Responsibility |
|---|---|
| `extensions/faq-widget/` | Shopify Online Store 2.0 Theme App Extension (Vanilla JS, JSON-LD) |
| `public/sdk/gimik-sdk.js` | Lazy-loaded, WCAG 2.1 AA, RTL-aware Shadow DOM SDK |
| `app/services/ai.server.ts` | Grounded Gemini Q&A + 5s timeout guard + support-email fallback |
| `app/services/agent.server.ts` | Multi-turn tool-calling agent (catalog, stock, cart, verified orders) |
| `app/services/cache.server.ts` | Two-tier SHA-256 (L1) + `pgvector` HNSW semantic cache (L2) |
| `app/services/billing.server.ts` | Unified Shopify/Stripe/Razorpay state machine & quota enforcement |
| `app/routes/internal.tasks.process-webhook.ts` | OIDC-verified Cloud Tasks worker + `DeadLetterJob` capture |
| `infra/main.tf` & `infra/alerts.tf` | Full GCP provisioning + Cloud Monitoring Slack alert policies |
| `tests/evals/`, `tests/e2e/`, `tests/load/` | Gemini grounding evals, Playwright Shadow DOM suite, and k6 load test |
| `INCIDENT_RUNBOOK.md` & `DEPLOYMENT.md` | Pooling math, canary rollout, <15s rollback, DLQ replay & Secret Manager |

---

## 3. Infrastructure Deployment & Asset Transfer
All GCP resources are defined declaratively in `infra/`.

1. **Transfer Ownership:**
   * Transfer Shopify Partner App ownership via Shopify Partner Support / Partner Dashboard (`Settings → Transfer app`).
   * Transfer GitHub repository, custom domain registrar, Resend domain, and Sentry project.
   * Provision the buyer's GCP project and apply Terraform:
     ```bash
     cd infra
     terraform init
     terraform apply -var="project_id=BUYER_GCP_ID" -var="image_uri=ARTIFACT_IMAGE_URI"
     ```
2. **Secret Manager Rotation Checklist (Post-Handover):**
   Rotate all secrets in GCP Secret Manager and deploy a fresh Cloud Run revision so new versions mount automatically:
   * `DATABASE_URL` & `DIRECT_URL` (rotate Postgres password)
   * `GEMINI_API_KEY`, `RESEND_API_KEY`, `UPSTASH_REDIS_REST_TOKEN`
   * `WIDGET_JWT_SECRET`, `IP_HASH_SALT`, `CRON_SECRET`
   * **Do NOT rotate `CREDENTIALS_ENCRYPTION_KEY` without running a re-encryption script** on existing `StoreConnection` and `HelpdeskConnection` rows.

---

## 4. Unit Economics & Margin Protection
* **Two-Tier Semantic Cache:** 55–65% of storefront questions resolve from L1/L2 `FaqCache` at $0 LLM cost.
* **Hard Margin Guardrails:** Monthly AI Credit caps automatically degrade to **Cache-Only Mode** at 100% usage rather than incurring runaway LLM bills.
* **Daily Margin Watchdog (`/cron/margin-watchdog`):** Alerts `ERROR_WEBHOOK_URL` / Slack if any tenant's 30-day LLM spend exceeds 25% of MRR.

---

## 5. First-30-Day Operational Runbook
* **Daily (2 min):** Glance at `#gimik-alerts` in Slack for 5xx spikes, p95 latency alerts, DLQ entries, or margin warnings.
* **Weekly (30 min):** Review Sentry unresolved issues and reply to merchant support tickets.
* **Deploys:** Merging to `main` automatically runs TypeScript checks, unit tests, Gemini AI evals (when prompt files change), Prisma migrations via Cloud Run Job, `/health` smoke test, and zero-downtime traffic promotion.
* **Emergency Rollback (under 15s):**
  ```bash
  gcloud run services update-traffic gimik-api --region=asia-south1 --to-revisions="PREVIOUS_REV=100"
  ```
* **DLQ Replay:** `npx tsx scripts/replay-dlq.ts webhooks-realtime`

## CI Verification & Untested Scope
- **Verified in CI (`ci.yml` & `deploy.yml`)**: `prisma migrate deploy` on pgvector Postgres, `typecheck`, `lint`, unit + `db-integration.test.ts` tests, `build`, 15/15 Playwright e2e tests, and Docker `/health` (`200`) / `/auth/dev-login` (`404`).
- **Still Untested**: Live Shopify app install (`shopify app deploy` + OAuth/proxy on a live store) and AI evals (requires `GEMINI_API_KEY`).
