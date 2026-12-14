#!/usr/bin/env bash
# vercel.json cron: 0 3 * * * (UTC) -> /api/adams-harness/modules/scheduled
. "$(dirname "$0")/adams-cron-lib.sh"
call_route "/api/adams-harness/modules/scheduled"
