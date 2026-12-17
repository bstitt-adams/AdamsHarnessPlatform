<#
  Provision the daily Hermes update-check job on Azure Container Apps.

  Creates:
    - user-assigned managed identity  id-hermes-updater (Contributor on ACR + app)
    - scheduled job  hermes-update-job  (cron 0 11 * * * = 5AM CST, UTC-only cron)
      image mcr.microsoft.com/azure-cli, mounts the existing 'hermes-data' share
      at /mnt/hermes-data and runs jobs/hermes-update-check.sh from it

  Reads GITHUB_TOKEN / TELEGRAM_* from adams-hermes-docker\env\hermes.env
  (private repo needs the token for the context-commit check).

  Re-run anytime - it is idempotent (skips existing assignments, re-uploads the
  script, recreates the job).
#>
param(
  [string] $ResourceGroup = 'rg-adams-platform',
  [string] $EnvName = 'adams-platform-env',
  [string] $AppName = 'adams-platform',
  [string] $AcrName = 'adamsplatformacr',
  [string] $JobName = 'hermes-update-job',
  [string] $IdentityName = 'id-hermes-updater',
  [string] $Cron = '0 11 * * *',
  [string] $StorageAccount = 'adamsplatformstuajoqhhaq',
  [string] $ShareName = 'hermes-data',
  [string] $MountPath = '/mnt/hermes-data',
  [string] $HermesEnvFile = 'C:\Users\BrianStitt\adams-hermes-docker\env\hermes.env',
  [string] $ScriptPath = "$PSScriptRoot\hermes-update-check.sh"
)

$ErrorActionPreference = 'Continue'
$azDir = 'C:\Program Files\Microsoft SDKs\Azure\CLI2\wbin'
if (-not (Get-Command az -ErrorAction SilentlyContinue) -and (Test-Path $azDir)) { $env:Path = "$azDir;$env:Path" }
function Step([string] $m) { Write-Host "==> $m" -ForegroundColor Cyan }
function Invoke-Native([scriptblock] $c) { & $c; if ($LASTEXITCODE -ne 0) { throw "failed ($LASTEXITCODE): $c" } }

function Read-EnvFile([string] $p) {
  $h = @{}; if (-not (Test-Path $p)) { return $h }
  Get-Content $p | ForEach-Object {
    if ($_ -match '^\s*#' -or $_ -notmatch '=') { return }
    $k, $v = $_ -split '=', 2; $k = $k.Trim(); $v = $v.Trim().Trim('"').Trim("'")
    if ($k -and $v) { $h[$k] = $v }
  }; return $h
}
$hermesEnv = Read-EnvFile $HermesEnvFile
# GITHUB_TOKEN is optional — the repo is public so the commits API works
# unauthenticated (60 req/hr limit, one call/day). Set if the repo goes private.

Step "managed identity $IdentityName"
Invoke-Native { az identity create -n $IdentityName -g $ResourceGroup -o none 2>$null }
$ident = az identity show -n $IdentityName -g $ResourceGroup -o json | ConvertFrom-Json
$principalId = $ident.principalId; $identityId = $ident.id
Start-Sleep 10   # let the principal propagate

Step "role assignments (Contributor: ACR + app)"
$acrId  = (az acr show -n $AcrName -g $ResourceGroup --query id -o tsv).Trim()
$appId  = (az containerapp show -n $AppName -g $ResourceGroup --query id -o tsv).Trim()
foreach ($scope in @($acrId, $appId)) {
  az role assignment create --assignee-object-id $principalId --assignee-principal-type ServicePrincipal `
    --role Contributor --scope $scope -o none 2>$null
  if ($LASTEXITCODE -ne 0) { Write-Host "   (assignment already present for $scope)" }
}

Step "upload update script to share $ShareName"
# Bash chokes on CRLF — normalize to LF before upload (git autocrlf checks out CRLF on Windows).
$lfPath = Join-Path $env:TEMP 'hermes-update-check.sh'
(Get-Content $ScriptPath -Raw) -replace "`r`n", "`n" | Set-Content $lfPath -NoNewline -Encoding ascii
$acctKey = (az storage account keys list -n $StorageAccount -g $ResourceGroup --query "[0].value" -o tsv).Trim()
Invoke-Native { az storage directory create --account-name $StorageAccount --account-key $acctKey `
  --share-name $ShareName --name jobs -o none 2>$null }
Invoke-Native { az storage file upload --account-name $StorageAccount --account-key $acctKey `
  --share-name $ShareName --source $lfPath --path "jobs/hermes-update-check.sh" -o none }

Step "create scheduled job $JobName ($Cron)"
# az containerapp job create has no --azure-file-* flags on this CLI build, so the
# job is PUT as ARM JSON (matches how the app's env storage is referenced).
$envId   = (az containerapp env show -n $EnvName -g $ResourceGroup --query id -o tsv).Trim()
$envLoc  = (az containerapp env show -n $EnvName -g $ResourceGroup --query location -o tsv).Trim()

$secretList = @()
if ($hermesEnv['GITHUB_TOKEN'])          { $secretList += @{ name='github-token';          value=$hermesEnv['GITHUB_TOKEN'] } }
if ($hermesEnv['TELEGRAM_BOT_TOKEN'])    { $secretList += @{ name='telegram-bot-token';    value=$hermesEnv['TELEGRAM_BOT_TOKEN'] } }
if ($hermesEnv['TELEGRAM_HOME_CHANNEL']) { $secretList += @{ name='telegram-home-channel'; value=$hermesEnv['TELEGRAM_HOME_CHANNEL'] } }

# Reuse the app's CRON_SECRET so the job can post to /api/system/changelog.
$cronSecret = $hermesEnv['CRON_SECRET']
if (-not $cronSecret) {
  $appSecrets = az rest --method post --url "https://management.azure.com$appId/listSecrets?api-version=2024-03-01" -o json | ConvertFrom-Json
  $match = $appSecrets.properties.secrets | Where-Object { $_.name -eq 'cron-secret' }
  if ($match) { $cronSecret = $match.value }
}
if ($cronSecret) { $secretList += @{ name='cron-secret'; value=$cronSecret } }

$envList = @(
  @{ name='ACR_NAME';         value=$AcrName },
  @{ name='ACR_LOGIN_SERVER'; value="$AcrName.azurecr.io" },
  @{ name='RESOURCE_GROUP';   value=$ResourceGroup },
  @{ name='APP_NAME';         value=$AppName },
  @{ name='STATE_FILE';       value="$MountPath/update-state.json" },
  @{ name='IDENTITY_CLIENT_ID'; value=$ident.clientId }
)
if ($hermesEnv['GITHUB_TOKEN'])          { $envList += @{ name='GITHUB_TOKEN';          secretRef='github-token' } }
if ($hermesEnv['TELEGRAM_BOT_TOKEN'])    { $envList += @{ name='TELEGRAM_BOT_TOKEN';    secretRef='telegram-bot-token' } }
if ($hermesEnv['TELEGRAM_HOME_CHANNEL']) { $envList += @{ name='TELEGRAM_HOME_CHANNEL'; secretRef='telegram-home-channel' } }
if ($cronSecret)                          { $envList += @{ name='CRON_SECRET';            secretRef='cron-secret' } }

$body = @{
  location = $envLoc
  identity = @{ type = 'UserAssigned'; userAssignedIdentities = @{ $identityId = @{} } }
  properties = @{
    environmentId = $envId
    configuration = @{
      triggerType = 'Schedule'
      scheduleTriggerConfig = @{ cronExpression = $Cron; parallelism = 1; replicaCompletionCount = 1 }
      replicaTimeout = 1800; replicaRetryLimit = 1
      secrets = $secretList
    }
    template = @{
      containers = @(@{
        name = 'updater'; image = 'mcr.microsoft.com/azure-cli'
        command = @('bash', "$MountPath/jobs/hermes-update-check.sh")
        resources = @{ cpu = 0.25; memory = '0.5Gi' }
        env = $envList
        volumeMounts = @(@{ volumeName = 'hermesdata'; mountPath = $MountPath })
      })
      volumes = @(@{ name = 'hermesdata'; storageType = 'AzureFile'; storageName = 'hermesdata' })
    }
  }
}
$jsonPath = Join-Path $env:TEMP 'hermes-update-job.json'
$body | ConvertTo-Json -Depth 10 | Set-Content $jsonPath -Encoding utf8
$subId = (az account show --query id -o tsv).Trim()
$jobUrl = "https://management.azure.com/subscriptions/$subId/resourceGroups/$ResourceGroup/providers/Microsoft.App/jobs/${JobName}?api-version=2024-03-01"
Invoke-Native { az rest --method put --url $jobUrl --body "@$jsonPath" -o none }

Step "done - manual run: az containerapp job start -n $JobName -g $ResourceGroup"
