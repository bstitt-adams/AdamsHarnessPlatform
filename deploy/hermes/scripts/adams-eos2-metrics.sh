#!/usr/bin/env bash
# vercel.json cron: 0 9 * * 1 (UTC) -> /api/eos2/scheduled-checks?check=metrics
. "$(dirname "$0")/adams-cron-lib.sh"
call_route "/api/eos2/scheduled-checks?check=metrics"
