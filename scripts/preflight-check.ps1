# scripts/preflight-check.ps1
# Verifies .env.production has all 20 required keys populated with non-placeholder values
# and shopify.app.toml has no remaining placeholder URLs before cloud cutover.

param(
    [string]$EnvFile = ".env.production",
    [string]$TomlFile = "shopify.app.toml"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RequiredKeys = @(
    "DATABASE_URL",
    "DIRECT_URL",
    "CREDENTIALS_ENCRYPTION_KEY",
    "WIDGET_JWT_SECRET",
    "IP_HASH_SALT",
    "CRON_SECRET",
    "CLOUDFLARE_ORIGIN_SECRET",
    "GEMINI_API_KEY",
    "SHOPIFY_API_SECRET",
    "STRIPE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET",
    "RAZORPAY_KEY_ID",
    "RAZORPAY_KEY_SECRET",
    "RAZORPAY_WEBHOOK_SECRET",
    "RESEND_API_KEY",
    "WHATSAPP_APP_SECRET",
    "WHATSAPP_VERIFY_TOKEN",
    "UPSTASH_REDIS_REST_URL",
    "UPSTASH_REDIS_REST_TOKEN",
    "ERROR_WEBHOOK_URL"
)

$PlaceholderPattern = 'your_.*_here|username:password|your-app-domain|default-app-home'
$Failures = @()

if (-not (Test-Path $EnvFile)) {
    $Failures += "Missing $EnvFile"
} else {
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

    foreach ($key in $RequiredKeys) {
        if (-not $EnvValues.ContainsKey($key) -or [string]::IsNullOrWhiteSpace($EnvValues[$key])) {
            $Failures += "Missing or empty key in ${EnvFile}: $key"
        } elseif ($EnvValues[$key] -match $PlaceholderPattern) {
            $Failures += "Placeholder value detected in ${EnvFile}: $key"
        }
    }
}

if (-not (Test-Path $TomlFile)) {
    $Failures += "Missing $TomlFile"
} else {
    $tomlContent = Get-Content -Path $TomlFile -Raw -Encoding UTF8
    if ($tomlContent -match 'your-app-domain\.com') {
        $Failures += "$TomlFile still contains placeholder 'your-app-domain.com'"
    }
    if ($tomlContent -match 'default-app-home') {
        $Failures += "$TomlFile still contains placeholder 'default-app-home'"
    }
}

if ($Failures.Count -gt 0) {
    Write-Host "PREFLIGHT CHECK FAILED ($($Failures.Count) issue(s)):" -ForegroundColor Red
    foreach ($f in $Failures) {
        Write-Host "  - $f" -ForegroundColor Red
    }
    exit 1
}

Write-Host "PREFLIGHT CHECK PASSED: All 20 secrets in $EnvFile and $TomlFile are ready." -ForegroundColor Green
exit 0
