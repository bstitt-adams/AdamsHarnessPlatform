#!/usr/bin/env bash
# vercel.json cron: 0 8 * * 1 (UTC) -> /api/eos2/weekly-digest
. "$(dirname "$0")/adams-cron-lib.sh"
call_route "/api/eos2/weekly-digest"
