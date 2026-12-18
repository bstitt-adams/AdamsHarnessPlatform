<#
  Build + deploy the web container (adams-web) and record it in the platform
  changelog so "what changed / when" is queryable via Telegram (module: changelog).

  Usage:
    .\deploy-web.ps1 -Tag my-feature
    .\deploy-web.ps1 -Tag hotfix -Summary "Fix sync-team-member 500"

  Steps: az acr build -> az containerapp update (web only) -> POST
  /api/system/changelog with CRON_SECRET (read from hermes.env or the app's
  secrets, same as create-update-job.ps1).
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)] [string] $Tag,
  [string] $Summary = '',
  [string] $ResourceGroup = 'rg-adams-platform',
  [string] $AppName = 'adams-platform',
  [string] $AcrName = 'adamsplatformacr',
  [string] $ContainerName = 'web',
  [string] $ImageName = 'adams-web',
  [string] $HermesEnvFile = 'C:\Users\BrianStitt\adams-hermes-docker\env\hermes.env',
  [string] $RepoRoot = ''
)
$ErrorActionPreference = 'Continue'
if (-not $RepoRoot) { $RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path }
# az acr build log streaming crashes the bundled CLI's cp1252 writer on chars
# like Next's [triangle] (PYTHONIOENCODING is ignored). --no-logs queues and returns;
# we poll the run status instead -- the build itself never depended on the stream.
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }
$azDir = 'C:\Program Files\Microsoft SDKs\Azure\CLI2\wbin'
if (-not (Get-Command az -ErrorAction SilentlyContinue) -and (Test-Path $azDir)) { $env:Path = "$azDir;$env:Path" }
function Step([string] $m) { Write-Host "==> $m" -ForegroundColor Cyan }
function Invoke-Native([scriptblock] $c) { & $c; if ($LASTEXITCODE -ne 0) { throw "failed ($LASTEXITCODE): $c" } }

$image = "$AcrName.azurecr.io/${ImageName}:$Tag"

Step "az acr build $ImageName`:$Tag (repo root: $RepoRoot)"
$runId = ([string](az acr build -r $AcrName -t "${ImageName}:$Tag" $RepoRoot --no-logs --query runId -o tsv)).Trim()
if (-not $runId) {
  # some CLI versions keep tracking the run despite --no-logs and print nothing
  # parseable — fall back to the most recent run in the registry
  Start-Sleep -Seconds 5
  $runId = ([string](az acr task list-runs -r $AcrName --top 1 --query "[0].runId" -o tsv)).Trim()
}
if (-not $runId) { throw "az acr build did not return a runId" }
Step "queued run $runId -- polling for completion"
$deadline = (Get-Date).AddMinutes(30)
$status = ''
do {
  Start-Sleep -Seconds 30
  $status = ([string](az acr task list-runs -r $AcrName --query "[?runId=='$runId'].status | [0]" -o tsv)).Trim()
} while ($status -notin @('Succeeded', 'Failed', 'Canceled', 'Error', 'Timeout') -and (Get-Date) -lt $deadline)
if ($status -ne 'Succeeded') {
  throw "acr build $runId ended with status '$status' -- run: az acr task logs -r $AcrName --run-id $runId"
}
Step "build $runId succeeded"

Step "az containerapp update --container-name $ContainerName"
Invoke-Native { az containerapp update -n $AppName -g $ResourceGroup `
  --container-name $ContainerName --image $image -o none }

$revision = (az containerapp show -n $AppName -g $ResourceGroup `
  --query 'properties.latestRevisionName' -o tsv).Trim()
Step "deployed -> revision $revision"

# --- changelog entry (fail-open) ---
$secret = ''
if (Test-Path $HermesEnvFile) {
  $m = Select-String -Path $HermesEnvFile -Pattern '^\s*CRON_SECRET\s*=\s*(.+?)\s*$'
  if ($m) { $secret = $m.Matches[0].Groups[1].Value.Trim('"').Trim("'") }
}
if (-not $secret) {
  $appId = (az containerapp show -n $AppName -g $ResourceGroup --query id -o tsv).Trim()
  $appSecrets = az rest --method post --url "https://management.azure.com$appId/listSecrets?api-version=2024-03-01" -o json | ConvertFrom-Json
  $match = $appSecrets.properties.secrets | Where-Object { $_.name -eq 'cron-secret' }
  if ($match) { $secret = $match.value }
}
$fqdn = (az containerapp show -n $AppName -g $ResourceGroup `
  --query 'properties.configuration.ingress.fqdn' -o tsv).Trim()
if ($secret -and $fqdn) {
  $entry = @{
    component   = 'web'
    environment = 'azure'
    summary     = $(if ($Summary) { $Summary } else { "Web container deployed: $ImageName`:$Tag" })
    imageTag    = "$ImageName`:$Tag"
    revision    = $revision
    actor       = $env:USERNAME
  } | ConvertTo-Json -Compress
  try {
    Invoke-RestMethod -Method Post -Uri "https://$fqdn/api/system/changelog" `
      -Headers @{ Authorization = "Bearer $secret" } -ContentType 'application/json' `
      -Body $entry -TimeoutSec 15 | Out-Null
    Step 'changelog entry posted'
  } catch { Write-Host "   changelog post failed: $($_.Exception.Message)" -ForegroundColor Yellow }
} else { Write-Host '   changelog skipped (no CRON_SECRET / fqdn)' -ForegroundColor Yellow }

Step "done"
