# Generates fresh cryptographically random production secrets.
# Run locally and paste output into your secrets manager or .env.production.

function New-HexSecret([int]$Bytes = 32) {
  $buf = New-Object byte[] $Bytes
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($buf)
  return ($buf | ForEach-Object { $_.ToString("x2") }) -join ""
}

Write-Host "SESSION_SECRET=$(New-HexSecret 32)"
Write-Host "JWT_SECRET=$(New-HexSecret 32)"
Write-Host "ENCRYPTION_KEY=$(New-HexSecret 32)"
Write-Host "CRON_SECRET=$(New-HexSecret 24)"
Write-Host "BACKUP_ENCRYPTION_KEY=$(New-HexSecret 32)"
