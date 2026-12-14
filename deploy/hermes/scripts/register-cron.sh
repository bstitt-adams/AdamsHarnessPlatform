#!/usr/bin/env bash
# Registers no-agent Hermes cron jobs mirroring vercel.json (UTC). Idempotent.
set -u
H=/opt/data
as_hermes() { s6-setuidgid hermes env HOME="$H/home" HERMES_HOME="$H" "$@"; }
existing="$(as_hermes hermes cron list 2>/dev/null || true)"
deliver="local"
[ -n "${TELEGRAM_BOT_TOKEN:-}" ] && [ -n "${TELEGRAM_HOME_CHANNEL:-}" ] && deliver="telegram"
ensure() {
  local name="$1" sched="$2" script="$3"
  if grep -q -- "$name" <<<"$existing"; then return 0; fi
  echo "[adams-bootstrap] registering cron $name ($sched UTC, deliver=$deliver)"
  as_hermes hermes cron create "$sched" --no-agent --script "$script" \
     --name "$name" --deliver "$deliver" --timezone UTC --catch-up off >/dev/null
}
ensure "adams-eos2-todos" "0 9 * * *" "adams-eos2-todos.sh"
ensure "adams-eos2-rocks" "0 9 * * 1" "adams-eos2-rocks.sh"
ensure "adams-eos2-metrics" "0 9 * * 1" "adams-eos2-metrics.sh"
ensure "adams-eos2-weekly-digest" "0 8 * * 1" "adams-eos2-weekly-digest.sh"
ensure "adams-module-builds-reconcile" "0 2 * * *" "adams-module-builds-reconcile.sh"
ensure "adams-modules-scheduled" "0 3 * * *" "adams-modules-scheduled.sh"
ensure "adams-platform-weekly-report" "0 18 * * 5" "adams-platform-weekly-report.sh"
