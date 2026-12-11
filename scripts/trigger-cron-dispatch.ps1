# Cron dispatch tick — calls /api/cron/dispatch which runs every cronJobs
# entry whose nextRunAt has passed (serialized via a per-job lock).
# Register: schtasks /create /tn "AdamsPlatform-CronDispatch" /sc minute /mo 15
#           /tr "powershell -File <this script>" /ru <user>

$repoRoot = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $repoRoot ".env.local"

$secret = $null
$appUrl = "https://adams-platform.delightfulground-f63f4c08.eastus2.azurecontainerapps.io"
Get-Content $envFile | ForEach-Object {
    $line = $_.Trim()
    if ($line -match '^CRON_SECRET=(.+)$') { $secret = $Matches[1].Trim('"').Trim("'") }
    if ($line -match '^CRON_DISPATCH_URL=(.+)$') { $appUrl = $Matches[1].Trim('"').Trim("'") }
    if ($line -match '^RECEIPT_IMPORT_URL=(.+)$') { $appUrl = $Matches[1].Trim('"').Trim("'") }
}

if (-not $secret) {
    Write-Error "CRON_SECRET not found in $envFile"
    exit 1
}

$uri = "$appUrl/api/cron/dispatch"
try {
    $resp = Invoke-RestMethod -Uri $uri -Method Get -Headers @{ Authorization = "Bearer $secret" } -TimeoutSec 300
    $summary = ($resp.results | ForEach-Object { "$($_.job):$($_.status)" }) -join " "
    "$(Get-Date -Format o)  checked=$($resp.checked)  $summary" |
        Out-File -Append (Join-Path $repoRoot "scripts\cron-dispatch.log")
} catch {
    "$(Get-Date -Format o)  ERROR: $($_.Exception.Message)" |
        Out-File -Append (Join-Path $repoRoot "scripts\cron-dispatch.log")
    exit 1
}
