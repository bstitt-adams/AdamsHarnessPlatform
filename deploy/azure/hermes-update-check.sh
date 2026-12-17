#!/usr/bin/env bash
# Daily Hermes update check — Azure Container Apps job.
#
# Detects a new digest on upstream nousresearch/hermes-agent:latest or a new
# commit touching svp-platform/deploy/hermes, then rebuilds the sidecar image
# with `az acr build` and updates the adams-platform container app (new
# revision = hermes restart). State persists on the mounted hermes-data share.
set -euo pipefail

ACR_NAME="${ACR_NAME:-adamsplatformacr}"
ACR_LOGIN_SERVER="${ACR_LOGIN_SERVER:-adamsplatformacr.azurecr.io}"
RESOURCE_GROUP="${RESOURCE_GROUP:-rg-adams-platform}"
APP_NAME="${APP_NAME:-adams-platform}"
CONTAINER_NAME="${CONTAINER_NAME:-hermes}"
UPSTREAM_IMAGE="${UPSTREAM_IMAGE:-nousresearch/hermes-agent}"
UPSTREAM_TAG="${UPSTREAM_TAG:-latest}"
REPO_URL="${REPO_URL:-https://github.com/bstitt-adams/AdamsHarnessPlatform.git}"
REPO_REF="${REPO_REF:-main}"
CONTEXT_PATH="${CONTEXT_PATH:-deploy/hermes}"
GH_REPO="${GH_REPO:-bstitt-adams/AdamsHarnessPlatform}"
STATE_FILE="${STATE_FILE:-/opt/data/update-state.json}"

log() { echo "$(date -u +%FT%TZ)  $*"; }

notify() {
  [ -n "${TELEGRAM_BOT_TOKEN:-}" ] && [ -n "${TELEGRAM_HOME_CHANNEL:-}" ] || return 0
  curl -fsS -m 10 "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage" \
    -d "chat_id=${TELEGRAM_HOME_CHANNEL}" --data-urlencode "text=$1" >/dev/null || true
}

changelog() {
  # Append-only platform changelog entry (fail-open). Needs CRON_SECRET.
  [ -n "${CRON_SECRET:-}" ] || return 0
  local fqdn
  fqdn=$(az containerapp show -n "$APP_NAME" -g "$RESOURCE_GROUP" \
    --query "properties.configuration.ingress.fqdn" -o tsv 2>/dev/null) || return 0
  [ -n "$fqdn" ] || return 0
  curl -fsS -m 15 -X POST "https://${fqdn}/api/system/changelog" \
    -H "Authorization: Bearer ${CRON_SECRET}" \
    -H "Content-Type: application/json" \
    --data "$1" >/dev/null 2>&1 || true
}

if [ -n "${IDENTITY_CLIENT_ID:-}" ]; then
  az login --identity --client-id "$IDENTITY_CLIENT_ID" -o none
else
  az login --identity -o none
fi
log "identity ok"

# --- upstream digest (Docker Hub anonymous token) ---
token=$(curl -fsS -m 20 "https://auth.docker.io/token?service=registry.docker.io&scope=repository:${UPSTREAM_IMAGE}:pull" \
  | grep -o '"token":"[^"]*"' | cut -d'"' -f4)
remote_digest=$(curl -fsSI -m 20 \
  -H "Authorization: Bearer ${token}" \
  -H "Accept: application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.index.v1+json" \
  "https://registry-1.docker.io/v2/${UPSTREAM_IMAGE}/manifests/${UPSTREAM_TAG}" \
  | tr -d '\r' | grep -i '^docker-content-digest:' | cut -d' ' -f2 | tr -d '[:space:]')
[ -n "$remote_digest" ] || { log "ERROR: no upstream digest"; exit 1; }
log "upstream digest: ${remote_digest:0:19}"

# --- last commit touching the build context (public repo; GITHUB_TOKEN optional) ---
gh_args=(-H "Accept: application/vnd.github+json")
[ -n "${GITHUB_TOKEN:-}" ] && gh_args+=(-H "Authorization: Bearer ${GITHUB_TOKEN}")
ctx_sha=$(curl -fsS -m 20 "${gh_args[@]}" \
  "https://api.github.com/repos/${GH_REPO}/commits?path=${CONTEXT_PATH}&sha=${REPO_REF}&per_page=1" \
  | grep -o '"sha": *"[^"]*"' | head -1 | cut -d'"' -f4)
[ -n "$ctx_sha" ] || { log "ERROR: no context commit sha (repo access? GITHUB_TOKEN set?)"; exit 1; }
log "context sha: ${ctx_sha:0:12}"

# --- compare with recorded state ---
known_digest=""; known_ctx=""
if [ -f "$STATE_FILE" ]; then
  known_digest=$(grep -o '"baseDigest": *"[^"]*"' "$STATE_FILE" | cut -d'"' -f4 || true)
  known_ctx=$(grep -o '"contextSha": *"[^"]*"' "$STATE_FILE" | cut -d'"' -f4 || true)
fi

if [ "$remote_digest" = "$known_digest" ] && [ "$ctx_sha" = "$known_ctx" ]; then
  log "no change — nothing to do"
  exit 0
fi
log "update detected (digest=$([ "$remote_digest" != "$known_digest" ] && echo yes || echo no), context=$([ "$ctx_sha" != "$known_ctx" ] && echo yes || echo no)) — rebuilding"

tag="auto-$(date -u +%Y%m%d-%H%M)"
az acr build -r "$ACR_NAME" -t "adams-hermes:${tag}" \
  "${REPO_URL}#${REPO_REF}:${CONTEXT_PATH}" -o none
log "built ${ACR_LOGIN_SERVER}/adams-hermes:${tag}"

az containerapp update -n "$APP_NAME" -g "$RESOURCE_GROUP" \
  --container-name "$CONTAINER_NAME" \
  --image "${ACR_LOGIN_SERVER}/adams-hermes:${tag}" -o none
log "container app updated — new revision rolling (hermes restarting)"

printf '{"baseDigest": "%s", "contextSha": "%s", "image": "%s", "updatedAt": "%s"}\n' \
  "$remote_digest" "$ctx_sha" "${ACR_LOGIN_SERVER}/adams-hermes:${tag}" "$(date -u +%FT%TZ)" > "$STATE_FILE"

changelog "$(printf '{"component":"hermes","environment":"azure","summary":"Hermes rebuilt and redeployed by daily update check","imageTag":"adams-hermes:%s","upstreamDigest":"%s","contextHash":"%s","actor":"hermes-update-job"}' "$tag" "$remote_digest" "$ctx_sha")"
notify "Hermes updated on Azure → adams-hermes:${tag} (digest ${remote_digest:7:12}, ctx ${ctx_sha:0:7})"
log "done"
