#!/usr/bin/env bash
# vercel.json cron: 0 2 * * * (UTC) -> /api/adams-harness/module-builds/reconcile
. "$(dirname "$0")/adams-cron-lib.sh"
call_route "/api/adams-harness/module-builds/reconcile"
