# Hermes Update Automation

Daily 5 AM checks keep the Hermes agent image current on both deployments.
Each job independently detects (a) a new digest on upstream
`nousresearch/hermes-agent:latest`, or (b) a change to the build context in
`deploy/hermes/`. On detection it rebuilds the image and restarts Hermes.

```
nousresearch/hermes-agent:latest ──┬─> local check ──> docker compose build --pull → up -d
          deploy/hermes/          └─> Azure check  ──> az acr build → az containerapp update
```

## deploy/hermes/ — canonical build context

`Dockerfile`, `scripts/` (Adams cron scripts), `cont-init.d/` — vendored from
`adams-hermes-docker/hermes/`, which is now **stale** (left on disk; do not edit).
Edit files here, commit, push: the Azure job picks up the change on its next run;
the local job picks up uncommitted edits too (it hashes the working tree).

Local compose reads it via `HERMES_BUILD_CONTEXT` in `adams-hermes-docker/.env`.

## Local — Windows Task Scheduler

- **Task:** `AdamsHermesUpdateCheck` — daily 5:00 AM local time,
  `StartWhenAvailable` (runs ASAP after a missed run; requires Docker Desktop running)
- **Script:** `deploy/local/hermes-update-check.ps1` (canonical) copied to
  `C:\Users\BrianStitt\adams-hermes-docker\hermes-update-check.ps1`
- **State:** `adams-hermes-docker\state\{base-digest,context-hash}.txt`
- **Log:** `adams-hermes-docker\logs\update-check.log`

Manual run:

```powershell
powershell -ExecutionPolicy Bypass -File C:\Users\BrianStitt\adams-hermes-docker\hermes-update-check.ps1
```

To force a rebuild: delete `state\context-hash.txt` (or the digest file).

## Azure — Container Apps Job `hermes-update-job`

- **Schedule:** cron `0 11 * * *` (5 AM CST; ACA cron is UTC-only so it reads
  6 AM during daylight time)
- **Runs:** `deploy/azure/hermes-update-check.sh` inside the
  `mcr.microsoft.com/azure-cli` image, mounted from the `hermes-data` Azure
  Files share at `/mnt/hermes-data/jobs/`
- **Identity:** user-assigned `id-hermes-updater` — Contributor on
  `adamsplatformacr` (queues `az acr build`) + Contributor on `adams-platform`
  (swaps the sidecar image → new revision = restart)
- **State:** `/mnt/hermes-data/update-state.json` on the share
- **Alerts:** Telegram if `TELEGRAM_BOT_TOKEN`/`TELEGRAM_HOME_CHANNEL` secrets set
- **Changelog:** POSTs to `POST /api/system/changelog` after each rebuild when
  `CRON_SECRET` is provisioned (pulled from the app's secrets at provision time)

Manual run / watch:

```powershell
az containerapp job start -n hermes-update-job -g rg-adams-platform
az containerapp job logs show -n hermes-update-job -g rg-adams-platform --container updater --tail 60
```

## Re-provisioning / updating the script

Edit `deploy/azure/hermes-update-check.sh`, then re-run:

```powershell
.\deploy\azure\create-update-job.ps1
```

It re-uploads the script to the share and rewrites the job definition
(idempotent — skips existing identities/role assignments).

## Platform changelog

Every automated change is recorded in the `systemChangelog` collection via
`POST /api/system/changelog` (auth: `Authorization: Bearer $CRON_SECRET`,
body `{component, environment, summary, imageTag?, upstreamDigest?, revision?}`)
and is queryable from Telegram — e.g. "when was Hermes last updated" or
"show the changelog".

Writers: both hermes-update-check jobs (component `hermes`) and
`deploy/azure/deploy-web.ps1` (component `web`). To log a web deploy, deploy
through the wrapper:

```powershell
.\deploy\azure\deploy-web.ps1 -Tag my-feature -Summary "What changed and why"
```
