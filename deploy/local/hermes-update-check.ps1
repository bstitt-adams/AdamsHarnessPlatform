<#
  Daily Hermes update check — local Docker.

  Detects:
    1. New digest on upstream nousresearch/hermes-agent:latest (vs state/base-digest.txt)
    2. Changed build context in <repo>/deploy/hermes (vs state/context-hash.txt)

  On change: docker compose build --pull hermes + up -d hermes (recreate = reboot),
  then records the new state. Registered as a Task Scheduler job (see deploy/README.md).

  The canonical copy of this script lives in the platform repo at
  deploy/local/hermes-update-check.ps1 — copy it to adams-hermes-docker\ to use it.
#>
[CmdletBinding()]
param(
  [string] $DockerRoot = 'C:\Users\BrianStitt\adams-hermes-docker',
  [string] $BuildContext = 'C:\Users\BrianStitt\OneDrive - Adams Electric Company\Documents\CascadeProjects\AdamsHarnessPlatform\svp-platform\deploy\hermes',
  [string] $UpstreamImage = 'nousresearch/hermes-agent:latest'
)

# Continue, not Stop: PS 5.1 turns native stderr (docker progress lines) into
# terminating errors when merged with 2>&1. Real failures are caught by exit codes.
$ErrorActionPreference = 'Continue'
$stateDir = Join-Path $DockerRoot 'state'
$logDir   = Join-Path $DockerRoot 'logs'
$logFile  = Join-Path $logDir 'update-check.log'
New-Item -ItemType Directory -Force $stateDir, $logDir | Out-Null

function Log([string] $msg) {
  $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $msg"
  Add-Content $logFile $line
  Write-Host $line
}

try {
  # --- 1. Upstream image digest ---
  $inspect = docker buildx imagetools inspect $UpstreamImage 2>&1
  if ($LASTEXITCODE -ne 0) { throw "imagetools inspect failed: $inspect" }
  $remoteDigest = ([regex]::Match($inspect, 'Digest:\s*(sha256:[0-9a-f]{64})')).Groups[1].Value
  if (-not $remoteDigest) { throw "could not parse upstream digest from: $inspect" }
  $knownDigestFile = Join-Path $stateDir 'base-digest.txt'
  $knownDigest = ''
  if (Test-Path $knownDigestFile) { $knownDigest = (Get-Content $knownDigestFile -Raw).Trim() }

  # --- 2. Build-context hash (sorted relative paths + per-file hashes) ---
  $files = Get-ChildItem -Recurse -File $BuildContext | Sort-Object FullName
  if (-not $files) { throw "build context empty: $BuildContext" }
  $ctxSha = [System.Security.Cryptography.SHA256]::Create()
  foreach ($f in $files) {
    $rel = $f.FullName.Substring($BuildContext.Length).TrimStart('\','/').Replace('\','/')
    $nameBytes = [Text.Encoding]::UTF8.GetBytes($rel + "`0")
    [void]$ctxSha.TransformBlock($nameBytes, 0, $nameBytes.Length, $null, 0)
    $bytes = [IO.File]::ReadAllBytes($f.FullName)
    if ($bytes.Length -gt 0) { [void]$ctxSha.TransformBlock($bytes, 0, $bytes.Length, $null, 0) }
  }
  [void]$ctxSha.TransformFinalBlock(@(), 0, 0)
  $contextHash = ($ctxSha.Hash | ForEach-Object { $_.ToString('x2') }) -join ''
  $knownCtxFile = Join-Path $stateDir 'context-hash.txt'
  $knownCtx = ''
  if (Test-Path $knownCtxFile) { $knownCtx = (Get-Content $knownCtxFile -Raw).Trim() }

  # --- 3. Decide ---
  $digestChanged = $remoteDigest -ne $knownDigest
  $ctxChanged = $contextHash -ne $knownCtx
  if (-not $digestChanged -and -not $ctxChanged) {
    Log "no change (digest $($remoteDigest.Substring(7,12)), context $($contextHash.Substring(0,12)))"
    exit 0
  }
  Log "update detected: upstreamDigest=$digestChanged context=$ctxChanged -> rebuilding hermes"

  # --- 4. Rebuild + recreate ---
  Push-Location $DockerRoot
  try {
    docker compose build --pull hermes 2>&1 | ForEach-Object { Log "  build| $_" }
    if ($LASTEXITCODE -ne 0) { throw "docker compose build failed ($LASTEXITCODE)" }
    docker compose up -d hermes 2>&1 | ForEach-Object { Log "  up| $_" }
    if ($LASTEXITCODE -ne 0) { throw "docker compose up failed ($LASTEXITCODE)" }
  } finally { Pop-Location }

  Set-Content $knownDigestFile $remoteDigest
  Set-Content $knownCtxFile $contextHash
  Log "done: adams-hermes recreated on $($remoteDigest.Substring(7,12)) / ctx $($contextHash.Substring(0,12))"
} catch {
  Log "ERROR: $($_.Exception.Message)"
  exit 1
}
