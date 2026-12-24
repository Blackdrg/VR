# scripts/upload-secrets.ps1
# Usage: .\scripts\upload-secrets.ps1 [-ProjectId "your-gcp-project-id"] [-EnvFile ".env.production"] [-DryRun]

param(
    [Parameter(Mandatory = $false)]
    [string]$ProjectId = "",
    [string]$EnvFile = ".env.production",
    [switch]$DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($ProjectId)) {
    $ProjectId = (gcloud config get-value project 2>$null | Out-String).Trim()
}
if ([string]::IsNullOrWhiteSpace($ProjectId)) {
    throw "ProjectId not provided and no default gcloud project is configured."
}

if (-not (Test-Path $EnvFile)) {
    throw "Env file not found: $EnvFile"
}

# Exact mapping matching infra/main.tf locals.runtime_secrets + gimik-db-direct-url
$SecretMap = [ordered]@{
    "DATABASE_URL"               = "gimik-db-pooled-url"
    "DIRECT_URL"                 = "gimik-db-direct-url"
    "CREDENTIALS_ENCRYPTION_KEY" = "gimik-enc-key"
    "WIDGET_JWT_SECRET"          = "gimik-widget-jwt"
    "IP_HASH_SALT"               = "gimik-ip-hash-salt"
    "CRON_SECRET"                = "gimik-cron-secret"
    "CLOUDFLARE_ORIGIN_SECRET"   = "gimik-cloudflare-origin-secret"
    "GEMINI_API_KEY"             = "gimik-gemini-api-key"
    "SHOPIFY_API_SECRET"         = "gimik-shopify-secret"
    "STRIPE_SECRET_KEY"          = "gimik-stripe-secret"
    "STRIPE_WEBHOOK_SECRET"      = "gimik-stripe-webhook-secret"
    "RAZORPAY_KEY_ID"            = "gimik-razorpay-key-id"
    "RAZORPAY_KEY_SECRET"        = "gimik-razorpay-key-secret"
    "RAZORPAY_WEBHOOK_SECRET"    = "gimik-razorpay-webhook-secret"
    "RESEND_API_KEY"             = "gimik-resend-api-key"
    "WHATSAPP_APP_SECRET"        = "gimik-whatsapp-app-secret"
    "WHATSAPP_VERIFY_TOKEN"      = "gimik-whatsapp-verify-token"
    "WHATSAPP_ACCESS_TOKEN"      = "gimik-whatsapp-access-token"
    "WHATSAPP_PHONE_NUMBER_ID"   = "gimik-whatsapp-phone-number-id"
    "HELPDESK_WEBHOOK_SECRET"    = "gimik-helpdesk-webhook-secret"
    "UPSTASH_REDIS_REST_URL"     = "gimik-upstash-url"
    "UPSTASH_REDIS_REST_TOKEN"   = "gimik-upstash-token"
    "ERROR_WEBHOOK_URL"          = "gimik-error-webhook"
}

# Parse .env.production safely (handles quoted values & '=' inside URLs)
$EnvValues = @{}
foreach ($rawLine in Get-Content -Path $EnvFile -Encoding UTF8) {
    $line = $rawLine.Trim()
    if (-not $line -or $line.StartsWith("#")) { continue }
    $idx = $line.IndexOf("=")
    if ($idx -lt 1) { continue }
    $key = $line.Substring(0, $idx).Trim()
    $val = $line.Substring($idx + 1).Trim()
    if (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'"))) {
        $val = $val.Substring(1, $val.Length - 2)
    }
    $EnvValues[$key] = $val
}

$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$Uploaded = 0
$Skipped = 0

foreach ($envKey in $SecretMap.Keys) {
    $secretId = $SecretMap[$envKey]
    if (-not $EnvValues.ContainsKey($envKey) -or [string]::IsNullOrWhiteSpace($EnvValues[$envKey])) {
        Write-Warning "SKIP: $envKey missing or empty in $EnvFile (target: $secretId)"
        $Skipped++
        continue
    }

    if ($DryRun) {
        Write-Host "[DRY-RUN] Would upload $envKey -> $secretId ($($EnvValues[$envKey].Length) chars)" -ForegroundColor Cyan
        $Uploaded++
        continue
    }

    $tmpFile = [System.IO.Path]::GetTempFileName()
    try {
        [System.IO.File]::WriteAllText($tmpFile, $EnvValues[$envKey], $Utf8NoBom)
        gcloud secrets describe $secretId --project=$ProjectId --quiet 2>$null | Out-Null
        if ($LASTEXITCODE -ne 0) {
            gcloud secrets create $secretId --project=$ProjectId --replication-policy="automatic" --quiet | Out-Null
        }
        gcloud secrets versions add $secretId --project=$ProjectId --data-file=$tmpFile --quiet | Out-Null
        Write-Host "OK: $envKey -> $secretId" -ForegroundColor Green
        $Uploaded++
    } finally {
        if (Test-Path $tmpFile) { Remove-Item -Path $tmpFile -Force }
    }
}

Write-Host "`nDone. Uploaded: $Uploaded | Skipped: $Skipped" -ForegroundColor Yellow
