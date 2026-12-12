variable "slack_channel_name" {
  type        = string
  description = "Slack channel name, e.g. #gimik-alerts"
}

variable "slack_auth_token" {
  type        = string
  sensitive   = true
  description = "Slack Bot OAuth token with chat:write scope"
}

# ── 1. Slack Notification Channel ───────────────────────────────────────────
resource "google_monitoring_notification_channel" "slack_alerts" {
  display_name = "Gimik Production Slack Alerts"
  type         = "slack"
  labels = {
    channel_name = var.slack_channel_name
  }
  sensitive_labels {
    auth_token = var.slack_auth_token
  }
}

# ── 2. Log-Based Distribution Metric for AI & Cache Latency ─────────────────
resource "google_logging_metric" "gimik_op_latency" {
  name        = "gimik_op_latency_ms"
  description = "Operation latency in ms emitted by traceAndLogLatency()"
  filter      = <<-EOT
    resource.type="cloud_run_revision"
    resource.labels.service_name="${google_cloud_run_v2_service.api.name}"
    jsonPayload.metricType="gimik_op_latency"
  EOT

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "DISTRIBUTION"
    unit        = "ms"

    labels {
      key         = "op"
      value_type  = "STRING"
      description = "Operation name (gemini.ask, gemini.agent, pgvector.l2)"
    }
  }

  value_extractor = "EXTRACT(jsonPayload.latencyMs)"

  label_extractors = {
    op = "EXTRACT(jsonPayload.op)"
  }

  bucket_options {
    exponential_buckets {
      num_finite_buckets = 20
      growth_factor      = 1.5
      scale              = 25 # Buckets from 25ms up to ~80s
    }
  }
}

# ── 3. Alert Policy: Cloud Run 5xx Error Rate > 1% for 5 Minutes ────────────
resource "google_monitoring_alert_policy" "cloud_run_5xx_rate" {
  display_name = "Gimik Cloud Run 5xx Rate > 1%"
  combiner     = "OR"
  enabled      = true

  conditions {
    display_name = "5xx ratio exceeds 1% over 5m"
    condition_monitoring_query_language {
      duration = "300s"
      query    = <<-MQL
        fetch cloud_run_revision
        | metric 'run.googleapis.com/request_count'
        | filter resource.service_name == '${google_cloud_run_v2_service.api.name}'
        | align rate(1m)
        | group_by [], [
            err: sum(if(metric.response_code_class == '5xx', val(), 0)),
            total: sum(val())
          ]
        | value [ratio: if(total > 0, err / total, 0)]
        | condition ratio > 0.01
      MQL
      trigger {
        count = 1
      }
    }
  }

  alert_strategy {
    auto_close = "1800s"
  }

  notification_channels = [google_monitoring_notification_channel.slack_alerts.id]

  documentation {
    mime_type = "text/markdown"
    content   = "Cloud Run `gimik-api` 5xx rate exceeded **1%** for 5 minutes. Check Sentry for `P2024` pool timeouts or upstream Gemini errors, and roll back via `gcloud run services update-traffic` if tied to a recent deploy."
  }
}

# ── 4. Alert Policy: Gemini Ask / Agent p95 Latency > 2,500ms ───────────────
resource "google_monitoring_alert_policy" "ai_p95_latency" {
  display_name = "Gimik AI Ask/Agent p95 Latency > 2.5s"
  combiner     = "OR"
  enabled      = true

  conditions {
    display_name = "gemini.ask or gemini.agent p95 > 2500ms for 5m"
    condition_threshold {
      filter = <<-EOT
        resource.type="cloud_run_revision"
        AND metric.type="logging.googleapis.com/user/${google_logging_metric.gimik_op_latency.name}"
        AND (metric.labels.op="gemini.ask" OR metric.labels.op="gemini.agent")
      EOT

      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_PERCENTILE_95"
        cross_series_reducer = "REDUCE_MAX"
        group_by_fields      = ["metric.labels.op"]
      }

      comparison      = "COMPARISON_GT"
      threshold_value = 2500
      duration        = "300s"

      trigger {
        count = 1
      }
    }
  }

  alert_strategy {
    auto_close = "1800s"
  }

  notification_channels = [google_monitoring_notification_channel.slack_alerts.id]

  documentation {
    mime_type = "text/markdown"
    content   = "p95 latency for `gemini.ask` or `gemini.agent` exceeded **2.5s** for 5 minutes. Verify Gemini API status and check whether semantic `FaqCache` hit rate dropped."
  }
}

# ── 5. Dead-Man's Switch: Critical Cron Log-Absence Alerts ──────────────────
resource "google_logging_metric" "cron_heartbeat" {
  name   = "gimik_cron_heartbeat"
  filter = <<-EOT
    resource.type="cloud_run_revision"
    resource.labels.service_name="${google_cloud_run_v2_service.api.name}"
    httpRequest.requestMethod="POST"
    httpRequest.status=200
    (httpRequest.requestUrl:"/cron/retention-purge" OR httpRequest.requestUrl:"/cron/catalog-sync" OR httpRequest.requestUrl:"/cron/billing-maintenance")
  EOT

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
  }
}

resource "google_monitoring_alert_policy" "cron_deadmans_switch" {
  display_name = "Gimik Cron Dead-Man's Switch (Missing Execution > 26h)"
  combiner     = "OR"
  enabled      = true

  conditions {
    display_name = "No successful cron execution in 26 hours"
    condition_absent {
      filter = <<-EOT
        resource.type="cloud_run_revision"
        AND metric.type="logging.googleapis.com/user/${google_logging_metric.cron_heartbeat.name}"
      EOT
      duration = "93600s" # 26 hours
      trigger {
        count = 1
      }
    }
  }

  alert_strategy {
    auto_close = "1800s"
  }

  notification_channels = [google_monitoring_notification_channel.slack_alerts.id]

  documentation {
    mime_type = "text/markdown"
    content   = "No 200 OK cron execution was observed for `/cron/retention-purge`, `/cron/catalog-sync`, or `/cron/billing-maintenance` in 26 hours. Check Cloud Scheduler OIDC auth and `CRON_SECRET`."
  }
}
