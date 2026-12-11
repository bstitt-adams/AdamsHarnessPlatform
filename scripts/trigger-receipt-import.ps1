# Daily trigger for the receipt-import cron route.
# Reads CRON_SECRET + target URL from .env.local and calls the endpoint.
# Registered via: scripts/register-receipt-import-task.ps1 (or manually with schtasks)

$repoRoot = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $repoRoot ".env.local"

$secret = $null
$appUrl = "http://adams-platform-test.eastus.azurecontainer.io:3000"
Get-Content $envFile | ForEach-Object {
    $line = $_.Trim()
    if ($line -match '^CRON_SECRET=(.+)$') { $secret = $Matches[1].Trim('"').Trim("'") }
    if ($line -match '^RECEIPT_IMPORT_URL=(.+)$') { $appUrl = $Matches[1].Trim('"').Trim("'") }
}

if (-not $secret) {
    Write-Error "CRON_SECRET not found in $envFile"
    exit 1
}

$uri = "$appUrl/api/cron/receipt-import"
try {
    $resp = Invoke-RestMethod -Uri $uri -Method Get -Headers @{ Authorization = "Bearer $secret" } -TimeoutSec 120
    "$(Get-Date -Format o)  imported=$($resp.imported) scanned=$($resp.scanned) dup=$($resp.skippedDuplicate)" |
        Out-File -Append (Join-Path $repoRoot "scripts\receipt-import.log")
} catch {
    "$(Get-Date -Format o)  ERROR: $($_.Exception.Message)" |
        Out-File -Append (Join-Path $repoRoot "scripts\receipt-import.log")
    exit 1
}
