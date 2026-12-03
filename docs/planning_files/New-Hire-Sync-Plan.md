# Implementation Plan — New Hire Sync + Cron Manager

Companion to `New-Hire-Sync-PRD.md`. Sequenced so each step lands working; P1 delivers value even before SharePoint access exists.

## P1 — Schema, parser, sync service, manual upload

1. **`lib/xlsx.ts`** — extract the jszip worksheet parser from `scripts/import-planning.mts` into a shared lib (sheets, sharedStrings, serial-date → Date, header map).
2. **`lib/schema.ts`** — add `SYNC_RUNS`, `CRON_JOBS` collection names + `SyncRunDoc`, `CronJobDoc` types; extend `TeamMemberDoc` with `eeCode`, `status: "onboarding"`, and the `onboarding` sub-object (fields per PRD §5.1).
3. **`firestore.rules`** — `syncRuns`, `cronJobs`: `read, write: if isAdmin()`. Sensitive onboarding steps live in `teamMembers/{id}/onboarding` subcollection — admin-only (per PRD open-Q1 option a).
4. **`lib/new-hires/parse.ts`** — workbook → `ParsedHire[]`: the 3 tracker tabs, 43-col map, checklist `done` rules (Y/REHIRE; any-entry for AD/AE/AG), `stage` + `missing` counters (mirrors MASTER LIST logic), matching chain `eeCode` → `emailPrimary` → `onboarding.syncKey` surrogate; merge into existing member on email hit rather than duplicating.
5. **`lib/new-hires/sync.ts`** — `syncHires(bytes)` → parse, match/merge into `teamMembers` (sheet-owned fields only — never touches avatar/auth/role/departments), absent→`onboarding.archived`, write `syncRuns` + update `cronJobs.last*`. One-way push only.
6. **`app/api/admin/new-hires/sync/route.ts`** — `POST` (requireAdmin) accepts multipart upload → `syncHires(bytes)`. This is path C and the test harness for everything else.
7. **Seed `cronJobs/new-hire-sync`** `{ enabled: true, intervalMinutes: 60, endpoint: "new-hire-sync" }` + register existing jobs (reconcile, eos2-checks, weekly-digest, cert-tracker) with `endpoint` URLs so the dispatcher can call them.

## P2 — Cron dispatcher + Cron Manager UI

8. **`app/api/cron/dispatch/route.ts`** — `GET`, `Authorization: Bearer $CRON_SECRET`. Loads enabled jobs where `nextRunAt <= now` (or no `lastRunAt`), runs each serialized: `lastRunAt`-lock check → execute (internal handler for `new-hire-sync`; HTTP GET w/ secret for URL jobs) → write `cronJobs.last*` + run record. 5-min tick from Hermes cron (add alongside reconcile).
9. **`app/(portal)/portal/admin/cron-manager/page.tsx`** — jobs table (name, schedule, last run + status badge, next run, failure streak), toggle enable, interval `<Input>`, **Run now** (admin-auth'd `POST /api/admin/cron-jobs/{id}/run` → same dispatcher path), expandable last-10 runs. New-hire card: upload dropzone + last sync counts.
10. **`app/api/admin/cron-jobs/*`** — PATCH (enable/interval) + POST run — requireAdmin, writes `cronJobs`.
11. Nav: add "Cron Manager" under Admin (find the admin nav config — likely `lib/` nav map or portal layout).

## P3 — Live SharePoint fetch

12. **`lib/new-hires/fetch.ts`** — `fetchWorkbook()` switch: Graph app creds (`GRAPH_TENANT_ID/CLIENT_ID/CLIENT_SECRET/DRIVE_ITEM_ID`) → MSAL client-credentials `Files.Read.All` content GET; else delegated refresh-token (`MS_REFRESH_TOKEN` → token endpoint → download). Bytes → `syncHires`.
13. Cron job switches `endpoint: "new-hire-sync"` from upload-mode to fetch-mode once creds exist; upload button stays as manual override.

## P4 — Read view + polish

14. **`portal/admin/new-hires` page** — stage filter chips, missing-counts columns, expandable checklist grid (reuse `project-data-views.tsx` spreadsheet mode against `newHires`).
15. Optional: `syncRuns`-driven admin notification on failure; dashboard widget of stage counts.

## Verification

- `scripts/` probe: run `syncHires` twice → second run 0 writes (idempotence), edit one row → 1 write, delete row → archived flag.
- Dispatch twice rapidly → second tick skips running job (lock).
- Rules: non-admin read of `newHires` → denied.
- Typecheck + prod build before deploy (scripts/*.mts are compiled).

## Effort & risk

- P1 ≈ half a day, P2 ≈ a day, P3 ≈ hours once credentials exist, P4 ≈ half a day.
- Biggest external blocker is unchanged: **Graph admin consent** (Clay). Path C keeps the feature real in the meantime.
- Data is HR-sensitive — keep `newHires` admin-only until role scoping is decided (PRD open-Q1).
