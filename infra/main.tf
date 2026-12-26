terraform {
  required_version = ">= 1.7"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
  }
}

variable "project_id" { type = string }
variable "region" { default = "asia-south1" }
variable "image_uri" { type = string }
variable "shopify_api_key" { type = string }
variable "cloud_run_url" {
  type    = string
  default = ""
}
variable "sentry_dsn" {
  type    = string
  default = ""
}
variable "shopify_app_handle" {
  type    = string
  default = "faq-objection-buster"
}
variable "stripe_price_pro" {
  type    = string
  default = ""
}
variable "stripe_price_growth" {
  type    = string
  default = ""
}
variable "razorpay_plan_pro" {
  type    = string
  default = ""
}
variable "razorpay_plan_growth" {
  type    = string
  default = ""
}
variable "stripe_price_enterprise" {
  type    = string
  default = ""
}
variable "razorpay_plan_enterprise" {
  type    = string
  default = ""
}
variable "shopify_scopes" {
  type    = string
  default = "read_products,write_products,read_orders,read_legal_policies,read_content"
}
variable "digest_from_email" {
  type    = string
  default = "digest@faq-objection-buster.app"
}
variable "cloudflare_proxied" {
  type    = string
  default = "true"
}

provider "google" {
  project = var.project_id
  region  = var.region
}

data "google_project" "current" {}

locals {
  service_name     = "gimik-api"
  resolved_app_url = var.cloud_run_url != "" ? var.cloud_run_url : "https://${local.service_name}-${data.google_project.current.number}.${var.region}.run.app"
}

# ── Service Accounts ────────────────────────────────────────────────────────
resource "google_service_account" "runtime" {
  account_id   = "gimik-runtime"
  display_name = "Gimik Cloud Run Runtime"
}

resource "google_service_account" "tasks_invoker" {
  account_id   = "gimik-tasks-invoker"
  display_name = "Gimik Cloud Tasks & Scheduler OIDC Invoker"
}

# ── Secret Manager Containers & IAM ─────────────────────────────────────────
locals {
  # Map: Cloud Run ENV_VAR => Secret Manager secret_id
  runtime_secrets = {
    DATABASE_URL               = "gimik-db-pooled-url"
    CREDENTIALS_ENCRYPTION_KEY = "gimik-enc-key"
    WIDGET_JWT_SECRET          = "gimik-widget-jwt"
    IP_HASH_SALT               = "gimik-ip-hash-salt"
    CRON_SECRET                = "gimik-cron-secret"
    CLOUDFLARE_ORIGIN_SECRET   = "gimik-cloudflare-origin-secret"
    GEMINI_API_KEY             = "gimik-gemini-api-key"
    SHOPIFY_API_SECRET         = "gimik-shopify-secret"
    STRIPE_SECRET_KEY          = "gimik-stripe-secret"
    STRIPE_WEBHOOK_SECRET      = "gimik-stripe-webhook-secret"
    RAZORPAY_KEY_ID            = "gimik-razorpay-key-id"
    RAZORPAY_KEY_SECRET        = "gimik-razorpay-key-secret"
    RAZORPAY_WEBHOOK_SECRET    = "gimik-razorpay-webhook-secret"
    RESEND_API_KEY             = "gimik-resend-api-key"
    WHATSAPP_APP_SECRET        = "gimik-whatsapp-app-secret"
    WHATSAPP_VERIFY_TOKEN      = "gimik-whatsapp-verify-token"
    WHATSAPP_ACCESS_TOKEN      = "gimik-whatsapp-access-token"
    WHATSAPP_PHONE_NUMBER_ID   = "gimik-whatsapp-phone-number-id"
    HELPDESK_WEBHOOK_SECRET    = "gimik-helpdesk-webhook-secret"
    UPSTASH_REDIS_REST_URL     = "gimik-upstash-url"
    UPSTASH_REDIS_REST_TOKEN   = "gimik-upstash-token"
    ERROR_WEBHOOK_URL          = "gimik-error-webhook"
  }

  all_secret_ids = toset(concat(values(local.runtime_secrets), ["gimik-db-direct-url"]))
}

resource "google_secret_manager_secret" "secrets" {
  for_each  = local.all_secret_ids
  secret_id = each.value
  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_iam_member" "runtime_accessor" {
  for_each  = google_secret_manager_secret.secrets
  secret_id = each.value.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.runtime.email}"
}

# ── Cloud Run Web Service ───────────────────────────────────────────────────
resource "google_cloud_run_v2_service" "api" {
  name     = local.service_name
  location = var.region
  ingress  = "INGRESS_TRAFFIC_ALL"

  template {
    service_account                  = google_service_account.runtime.email
    max_instance_request_concurrency = 80
    timeout                          = "60s"

    scaling {
      min_instance_count = 1
      max_instance_count = 20
    }

    containers {
      image = var.image_uri
      resources {
        limits = {
          cpu    = "2"
          memory = "1Gi"
        }
      }

      env {
        name  = "NODE_ENV"
        value = "production"
      }
      env {
        name  = "CLOUD_TASKS_PROJECT"
        value = var.project_id
      }
      env {
        name  = "CLOUD_TASKS_LOCATION"
        value = var.region
      }
      env {
        name  = "SHOPIFY_API_KEY"
        value = var.shopify_api_key
      }
      env {
        name  = "TASKS_SA_EMAIL"
        value = google_service_account.tasks_invoker.email
      }
      env {
        name  = "CLOUD_TASKS_INVOKER_SA"
        value = google_service_account.tasks_invoker.email
      }
      env {
        name  = "REQUIRE_WIDGET_SESSION_TOKEN"
        value = "true"
      }
      env {
        name  = "SCOPES"
        value = var.shopify_scopes
      }
      env {
        name  = "CLOUD_TASKS_ENABLED"
        value = "true"
      }
      env {
        name  = "CLOUD_TASKS_PROJECT"
        value = var.project_id
      }
      env {
        name  = "CLOUD_TASKS_LOCATION"
        value = var.region
      }
      env {
        name  = "CLOUDFLARE_PROXIED"
        value = var.cloudflare_proxied
      }
      env {
        name  = "DIGEST_FROM_EMAIL"
        value = var.digest_from_email
      }
      env {
        name  = "STRIPE_AUTOMATIC_TAX"
        value = "true"
      }
      env {
        name  = "SELLER_GST_STATE_CODE"
        value = "03"
      }
      env {
        name  = "GEMINI_PRIMARY_MODEL"
        value = "gemini-2.5-flash-lite"
      }
      env {
        name  = "GEMINI_FALLBACK_MODEL"
        value = "gemini-2.5-flash"
      }
      env {
        name  = "GEMINI_AGENT_MODEL"
        value = "gemini-2.5-flash-lite"
      }
      env {
        name  = "GEMINI_EMBEDDING_MODEL"
        value = "gemini-embedding-2"
      }
      env {
        name  = "META_GRAPH_API_VERSION"
        value = "v27.0"
      }
      env {
        name  = "CLOUD_RUN_URL"
        value = local.resolved_app_url
      }
      env {
        name  = "SHOPIFY_APP_URL"
        value = local.resolved_app_url
      }
      env {
        name  = "CLOUD_TASKS_SERVICE_URL"
        value = local.resolved_app_url
      }
      env {
        name  = "SHOPIFY_APP_HANDLE"
        value = var.shopify_app_handle
      }
      env {
        name  = "STRIPE_PRICE_PRO"
        value = var.stripe_price_pro
      }
      env {
        name  = "STRIPE_PRICE_GROWTH"
        value = var.stripe_price_growth
      }
      env {
        name  = "STRIPE_PRICE_ENTERPRISE"
        value = var.stripe_price_enterprise
      }
      env {
        name  = "RAZORPAY_PLAN_PRO"
        value = var.razorpay_plan_pro
      }
      env {
        name  = "RAZORPAY_PLAN_GROWTH"
        value = var.razorpay_plan_growth
      }
      env {
        name  = "RAZORPAY_PLAN_ENTERPRISE"
        value = var.razorpay_plan_enterprise
      }
      env {
        name  = "SENTRY_DSN"
        value = var.sentry_dsn
      }

      dynamic "env" {
        for_each = local.runtime_secrets
        content {
          name = env.key
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.secrets[env.value].secret_id
              version = "latest"
            }
          }
        }
      }

      startup_probe {
        http_get { path = "/health" }
        initial_delay_seconds = 5
        period_seconds        = 5
        failure_threshold     = 6
      }
    }
  }
}

# Allow Cloud Tasks / Scheduler service account to invoke Cloud Run via OIDC
resource "google_cloud_run_v2_service_iam_member" "tasks_run_invoker" {
  name     = google_cloud_run_v2_service.api.name
  location = var.region
  role     = "roles/run.invoker"
  member   = "serviceAccount:${google_service_account.tasks_invoker.email}"
}

# ── Cloud Run Job for Prisma Migrations (Direct Postgres URL) ───────────────
resource "google_cloud_run_v2_job" "migrate" {
  name     = "gimik-db-migrate"
  location = var.region

  template {
    template {
      service_account = google_service_account.runtime.email
      max_retries     = 1
      containers {
        image   = var.image_uri
        command = ["npx"]
        args    = ["prisma", "migrate", "deploy"]
        env {
          name = "DIRECT_URL"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.secrets["gimik-db-direct-url"].secret_id
              version = "latest"
            }
          }
        }
        env {
          name = "DATABASE_URL"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.secrets["gimik-db-direct-url"].secret_id
              version = "latest"
            }
          }
        }
      }
    }
  }
}

# ── 3 Isolated Cloud Tasks Queues ───────────────────────────────────────────
locals {
  queues = {
    webhooks-realtime = { dispatches = 20, concurrent = 25, attempts = 8, min_bo = "5s", max_bo = "300s" }
    catalog-sync      = { dispatches = 2, concurrent = 5, attempts = 5, min_bo = "30s", max_bo = "600s" }
    digests-and-crons = { dispatches = 1, concurrent = 3, attempts = 4, min_bo = "60s", max_bo = "600s" }
  }
}

resource "google_cloud_tasks_queue" "queues" {
  for_each = local.queues
  name     = each.key
  location = var.region

  rate_limits {
    max_dispatches_per_second = each.value.dispatches
    max_concurrent_dispatches = each.value.concurrent
  }

  retry_config {
    max_attempts       = each.value.attempts
    min_backoff        = each.value.min_bo
    max_backoff        = each.value.max_bo
    max_doublings      = 4
    max_retry_duration = "3600s"
  }
}

# Allow runtime SA to enqueue tasks & impersonate tasks_invoker for OIDC
resource "google_project_iam_member" "runtime_tasks_enqueuer" {
  project = var.project_id
  role    = "roles/cloudtasks.enqueuer"
  member  = "serviceAccount:${google_service_account.runtime.email}"
}

resource "google_service_account_iam_member" "runtime_act_as_invoker" {
  service_account_id = google_service_account.tasks_invoker.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.runtime.email}"
}

# ── Cloud Scheduler Cron Jobs (IST = Asia/Kolkata) ──────────────────────────
locals {
  crons = {
    billing-maintenance = { schedule = "0 1 * * *", path = "/cron/billing-maintenance" }
    retention-purge     = { schedule = "0 2 * * *", path = "/cron/retention-purge" }
    margin-watchdog     = { schedule = "0 8 * * *", path = "/cron/margin-watchdog" }
    objection-digest    = { schedule = "30 3 * * *", path = "/cron/objection-digest" }
    onboarding-emails   = { schedule = "0 10 * * *", path = "/cron/onboarding-emails" }
    weekly-digest       = { schedule = "0 9 * * MON", path = "/cron/weekly-digest" }
    catalog-sync        = { schedule = "0 */6 * * *", path = "/cron/catalog-sync" }
  }
}

resource "google_cloud_scheduler_job" "crons" {
  for_each  = local.crons
  name      = "gimik-${each.key}"
  region    = var.region
  schedule  = each.value.schedule
  time_zone = "Asia/Kolkata"

  http_target {
    http_method = "POST"
    uri         = "${google_cloud_run_v2_service.api.uri}${each.value.path}"
    oidc_token {
      service_account_email = google_service_account.tasks_invoker.email
      audience              = google_cloud_run_v2_service.api.uri
    }
  }
}
