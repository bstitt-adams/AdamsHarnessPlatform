#!/usr/bin/env bash
# vercel.json cron: 0 18 * * 5 (UTC) -> /api/admin/platform-development/weekly-report
. "$(dirname "$0")/adams-cron-lib.sh"
call_route "/api/admin/platform-development/weekly-report"
