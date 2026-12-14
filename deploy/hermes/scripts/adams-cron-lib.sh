#!/usr/bin/env bash
# Shared helper: call a website cron route. Silent on success (no Telegram
# message); prints a short alert on failure so Hermes delivers it.
[ -f /run/adams/cron.env ] && . /run/adams/cron.env
call_route() {
  local path="$1" url body code
  url="${ADAMS_WEB_URL:-http://127.0.0.1:3000}${path}"
  if [ -z "${CRON_SECRET:-}" ]; then echo "Adams cron ${path}: CRON_SECRET not set in container"; return 0; fi
  body="$(mktemp)"
  code="$(curl -sS -o "$body" -w '%{http_code}' --max-time 600 \
          -H "Authorization: Bearer ${CRON_SECRET}" "$url" 2>&1)" || true
  case "$code" in
    2??) : ;;  # success: stay silent
    *) echo "⚠ Adams cron failed: GET ${path} -> ${code}"; head -c 500 "$body"; echo ;;
  esac
  rm -f "$body"
}
