# Implementation Plan — New Hire Sync + Cron Manager

Companion to `New-Hire-Sync-PRD.md`. **Revised Dec 11** after parsing the actual
workbook and settling the open questions.

## Verified workbook facts (Dec 11 parse)

- **425 hires**: MC AEC tab = 210, All Other = 152, CPR = 63. Locations: MC/RAL/CLT/GSO/Wilm.
- **Column layouts differ per tab** — MC/CPR carry craft columns (`OSHA Card`,
  `10-Panel Drug Screen`, `GC Orientation`) that All Other lacks; owner names differ
  (`(Tangie)` vs `(Holly)` on Spectrum/Email-to-Shelly). **Parser must key off
  header names, never positions.**
- Checklist values seen: `Y`, `REHIRE`, `REQUESTED`, free-text notes; Vehicle Needs
  holds `company vehicle`/`Vehicle Allowance`; sizes `S–XL`/`-`; Onboarding Location
  `GSO`/`WIL`.
- Dates are Excel serials (46027 ≈ early Jan 2026). Source is a numeric code
  (95/110/1262/2074…) — referral/agency code; `Fee` is mostly empty — import as-is.
- EE CODE: `ROD9500`-style; `Z`-prefixed on CPR tab (contractor codes) — keep verbatim.
- MASTER LIST + REPORTING are computed rollups (region splits incl. Field-Wilmington
  and MC-AVC/MC-CLT jobsite mapping) — skip parsing; reproduce in-app later.

## Decisions (Dec 11)

- **PII:** sensitive steps (drug screen, background, MVR + results) live in
  `teamMembers/{memberId}/onboarding` — **admin-only subcollection** (rules).
  The member doc itself gets only non-sensitive fields + a sanitized `onboardingSummary`
  (`stage`, `missingCounts`) for dashboards.
- **Fetch:** automated cron poll via Graph **app-only** creds — add `Files.Read.All`
  to the *existing* `AdamsPlatform-ReceiptImport` app registration so one IT
  consent grants both `Mail.Read` (receipts) and `Files.Read.All` (workbook).
  Manual upload (path C) ships first — zero blockers. Graph **webhook** noted as a
  later option only if we move notifications to an HTTPS host (ACI is HTTP-only).
- **UI:** both — onboarding filter/badges on Team Members **and** a dedicated
  `/portal/new-hires` pipeline view.
- **Cron:** unified **Cron Manager** (`cronJobs` registry + `/api/cron/dispatch` +
  admin UI). The `receipt-import` route built Dec 11 gets **registered as a
  `cronJobs` entry** (dispatcher invokes its URL) rather than its own scheduler.

## P1 — Schema, parser, sync service, manual upload

1. **`lib/xlsx.ts`** — shared worksheet parser (extract from
   `scripts/import-planning.mts` jszip usage): sheets, sharedStrings,
   serial-date → `YYYY-MM-DD`, header-name → column map.
2. **`lib/schema.ts`** —
   - `COLLECTIONS.SYNC_RUNS`, `COLLECTIONS.CRON_JOBS` + `SyncRunDoc`, `CronJobDoc`.
   - `TeamMemberDoc`: add `eeCode?`, `status?: "onboarding"`, `onboardingSummary?:
     { stage, missingPreHire, missingOnboarding, missingPostHire, hireDate }`.
   - `MemberOnboardingDoc` (subcollection type): `sheet`, all date fields,
     `supervisor`, `jobsite`, `source`, `fee`, `checklist: Record<stepKey,{value,done}>`,
     `stage`, `missing`, `itNeeds`, `vehicleNeeds`, `tshirt`, `gloves`, `translator`,
     `archived`, `syncedAt`, `rowHash`, `syncKey`.
3. **`firestore.rules`** — `syncRuns`, `cronJobs`: admin-only. New block:
   `match /teamMembers/{id}/onboarding/{doc} { allow read, write: if isAdmin(); }`.
4. **`lib/new-hires/parse.ts`** — workbook → `ParsedHire[]`:
   - 3 tracker tabs by name; skip formula/computed tabs.
   - Header-name → field map per tab (handles the MC/CPR vs All Other differences).
   - `done` rules: `Y`/`REHIRE` = done; `REQUESTED`/other text = not done; any entry
     counts for size/translator fields (per HOW TO tab).
   - `stage` = pre-hire → onboarding → post-hire → complete (same gates as the
     sheet's RED/YELLOW name coloring); `missing` counts per phase.
   - Match chain: `eeCode` → `emailPrimary` → surrogate `ln_<last>_<first>_<hireDate>`
     stored as `syncKey`.
5. **`lib/new-hires/sync.ts`** — `syncHires(bytes)`: parse → upsert `teamMembers`
   (member fields: name/email/phone/title/status/eeCode/onboardingSummary only —
   never touches avatar/auth/role/departments) → write sensitive checklist to
   `onboarding/detail` doc in the subcollection → absent rows set `archived` →
   `syncRuns` record → `cronJobs.last*` update.
6. **`app/api/admin/new-hires/sync/route.ts`** — `POST` (requireAdmin) multipart
   upload → `syncHires(bytes)`. Test harness + manual path.
7. **Seed `cronJobs`** — `new-hire-sync` (60 min, disabled until fetch works),
   `receipt-import` (daily, calls the existing route), plus existing endpoints
   (reconcile, weekly-report, cert-tracker).

## P2 — Cron dispatcher + Cron Manager UI

8. **`app/api/cron/dispatch/route.ts`** — `GET`, `Bearer $CRON_SECRET`. Runs
   enabled jobs where `nextRunAt <= now`, serialized with a per-job lock
   (`runningSince` guard — the LMS-import dupe lesson). Internal handlers run
   in-process (`new-hire-sync` fetch+sync); URL jobs get a signed GET.
9. **`app/(portal)/portal/admin/cron-manager/page.tsx`** — jobs table (name,
   schedule, last run + status, next run, failure streak), enable toggle,
   interval editor, **Run now**, expandable `syncRuns` history, new-hire upload
   dropzone. **`/api/admin/cron-jobs/[id]`** PATCH + `/run` POST (requireAdmin).
10. Nav: "Cron Manager" under Admin.
11. Replace the `AdamsPlatform-ReceiptImport` Windows scheduled task with a single
    5-min task hitting `/api/cron/dispatch` (keeps the trigger off-cloud; vercel.json
    entry stays for the Vercel deployment).

## P3 — Live SharePoint fetch

12. **`lib/new-hires/fetch.ts`** — app-only token (same `GRAPH_*` envs the receipt
    import uses) → resolve the share link to a driveItem
    (`GET /shares/u!<b64url(shareUrl)>/driveItem`) → `GET .../content` bytes →
    `syncHires`. Fallback: env `NEW_HIRES_DRIVE_ITEM` (driveId:itemId) for a direct hit.
13. Requires `Files.Read.All` admin consent on `AdamsPlatform-ReceiptImport`
    (request once with `Mail.Read`). Upload button remains as manual override.

## P4 — Views

14. **Team Members** — `status==="onboarding"` filter, stage badge column,
    missing-count chips; member detail gains an Onboarding section (admin-only
    fetch from the subcollection) rendering the checklist grid.
15. **`/portal/new-hires` page** — pipeline view: stage filter chips, region/location
    grouping (mirror MASTER LIST logic incl. Wilmington + MC-AVC/CLT splits),
    upcoming onboarding dates, per-hire expandable checklist.
16. **Derived actions** (from the data): "stuck in pre-hire > 7 days" alert on the
    page + optional admin notification; 60/90-day review reminders as Traction
    todos for the supervisor; provisioning feed (IT/vehicle/uniform needs) surfaced
    in the new-hires view.

## Verification

- Probe script: run `syncHires` twice → second run 0 writes; edit one row → 1
  write; remove row → `archived`.
- Dispatch twice rapidly → second tick skips the locked job.
- Rules: non-admin read of `teamMembers/*/onboarding/*` → denied.
- `npx tsc --noEmit` + `az acr build` + container restart.

## Effort & risk

- P1 ≈ half day · P2 ≈ a day · P3 ≈ hours once consent lands · P4 ≈ half day.
- External blocker: **Graph admin consent** (IT) — same request covers Mail.Read
  + Files.Read.All. Manual upload keeps the feature live meanwhile.
