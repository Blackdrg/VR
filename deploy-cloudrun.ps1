<#
.SYNOPSIS
  2-Pass Cloud Run + Supabase deployment script for Gimik Omnichannel Commerce AI.
  Reads secrets from .env, runs Prisma migrations, deploys Dockerfile to Cloud Run
  (--port 8080 --min-instances 1 in asia-south1, aligned with Terraform & deploy.yml),
  and updates SHOPIFY_APP_URL.
#>
param(
  [string]$ServiceName = "gimik-api",
  [string]$Region = "asia-south1",
  [string]$ProjectId = (gcloud config get-value project 2>$null)
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path ".env")) {
  throw ".env file not found. Copy .env.example to .env and populate required secrets."
}

$envMap = @{}
Get-Content ".env" | ForEach-Object {
  if ($_ -match '^([A-Z0-9_]+)=(.*)$') {
    $envMap[$matches[1]] = $matches[2].Trim()
  }
}

$required = @(
  "DATABASE_URL",
  "DIRECT_URL",
  "SHOPIFY_API_KEY",
  "SHOPIFY_API_SECRET",
  "SHOPIFY_APP_URL",
  "GEMINI_API_KEY",
  "WIDGET_JWT_SECRET",
  "CREDENTIALS_ENCRYPTION_KEY"
)
foreach ($key in $required) {
  $val = $envMap[$key]
  if (-not $val -or $val -match 'your_.*_here|username:password|your-app-domain') {
    throw "Missing or placeholder value for $key in .env"
  }
}

Write-Host "1/4 Running Prisma migrations against Supabase..." -ForegroundColor Cyan
npx prisma migrate deploy

$secretKeys = @("DATABASE_URL", "DIRECT_URL", "SHOPIFY_API_SECRET", "GEMINI_API_KEY", "WIDGET_JWT_SECRET", "CREDENTIALS_ENCRYPTION_KEY")
$envYamlPath = [System.IO.Path]::GetTempFileName() + ".yaml"
$yamlLines = @('NODE_ENV: "production"')
foreach ($k in $envMap.Keys) {
  if ($envMap[$k] -and ($secretKeys -notcontains $k)) {
    $escaped = $envMap[$k].Replace('"', '\"')
    $yamlLines += "${k}: `"$escaped`""
  }
}
Set-Content -Path $envYamlPath -Value ($yamlLines -join "`n") -Encoding UTF8
$secretBindings = ($secretKeys | ForEach-Object { "$_=${_}:latest" }) -join ","

Write-Host "2/4 Deploying container to Cloud Run ($ServiceName in $Region, project $ProjectId)..." -ForegroundColor Cyan
try {
  gcloud run deploy $ServiceName `
    --source . `
    --project $ProjectId `
    --region $Region `
    --port 8080 `
    --min-instances 1 `
    --max-instances 20 `
    --concurrency 80 `
    --cpu 2 `
    --memory 1Gi `
    --timeout 60 `
    --no-cpu-throttling `
    --cpu-boost `
    --allow-unauthenticated `
    --env-vars-file $envYamlPath `
    --set-secrets $secretBindings
} finally {
  Remove-Item -Path $envYamlPath -ErrorAction SilentlyContinue
}

$serviceUrl = (gcloud run services describe $ServiceName --project $ProjectId --region $Region --format "value(status.url)").Trim()
if (-not $serviceUrl) {
  throw "Failed to retrieve Cloud Run service URL."
}

Write-Host "3/4 Updating SHOPIFY_APP_URL=$serviceUrl on Cloud Run..." -ForegroundColor Cyan
gcloud run services update $ServiceName `
  --project $ProjectId `
  --region $Region `
  --update-env-vars "SHOPIFY_APP_URL=$serviceUrl"

Write-Host "4/4 Live URL: $serviceUrl" -ForegroundColor Green
if (Select-String -Path "shopify.app.toml" -Pattern "your-app-domain\.com" -Quiet) {
  Write-Warning "shopify.app.toml still contains placeholder 'your-app-domain.com' in [app_proxy]. Update it to $serviceUrl/proxy before running 'npx shopify app deploy'."
}
Write-Host "Next: Update application_url, [app_proxy].url, and redirect_urls in shopify.app.toml to $serviceUrl and run 'npx shopify app deploy'."
