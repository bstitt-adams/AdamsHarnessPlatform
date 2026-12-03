# PRD — New Hire Tracker Sync + Cron Manager

**Status:** Draft v1 — for review/iteration before build
**Related project:** "Onboarding Checklist Workflow" (Projects board)
**Source file:** `2026 NEW HIRES _.xlsx` (Brian Stitt's OneDrive for Business, shared via SharePoint link)

---

## 1. Problem

New-hire onboarding is tracked in an Excel workbook that HR/admin staff edit manually. The platform has no visibility into it: hiring progress, checklist completion, and milestone dates live only in the spreadsheet. We want the platform to mirror the workbook automatically — powering dashboards, reminders, and eventually platform-driven workflows — without changing how the team uses Excel today.

Secondary problem: scheduled jobs (this sync, plus future ones like cert-expiry scans and the weekly digest) currently exist as ad-hoc endpoints with no visibility or control. Admins need a single place to see what runs, when, and whether it worked.

## 2. Goals & non-goals

**Goals**
- G1 — The platform holds a current, queryable copy of every new hire and their 19-step checklist state, refreshed on a schedule.
- G2 — A **Cron Manager** admin section shows all scheduled jobs: next/last run, outcome, enable/disable, interval, and Run-now.
- G3 — Sync is idempotent and never loses data; deletes/archival in Excel are handled deliberately (soft-archive, not silent deletion).
- G4 — Sensitive fields (drug screen, background, MVR) are access-controlled, not broadly readable.

**Non-goals (v1)**
- Two-way write-back to Excel (read-only mirror first; write-back is a later decision — it risks clobbering formula columns).
- Replacing the workbook. The Excel stays the system of record for HR data entry in v1.
- Auto-creating portal accounts for new hires.

## 3. The workbook (as found)

11 tabs. Three are **source-of-truth trackers** with identical shape (43 columns, ~425 rows total):

| Tab | Role | Rows |
|---|---|---|
| MC AEC New Hires | Source — MC location hires | ~210 |
| All Other AEC New Hires | Source — CLT/RAL/GSO | ~152 |
| CPR New Hires | Source — CPR division | ~63 |
| MASTER LIST | **Computed union — never typed** | 428 |
| REPORTING | Computed dashboard | — |
| HOW TO USE / ARCHIVE / Archive tabs / Lists / BC | Instructions, year-end roll, dropdown lists | — |

**Row columns** (per tracker tab): Count, Last, First, On-Boarding Date, Hire Date, 60/90-Day + 6-Month dates (computed), EE CODE, Position, Location, Supervisor, Jobsite, Source, Fee, Phone, Email — then a **checklist** of milestone columns.

**Checklist semantics (from HOW TO):**
- Values: `Y` = done, `REHIRE` = done (not needed — worked here before), `REQUESTED` = asked for but not received (**counts as not-done**), any other text = note (not-done except size/translator fields where any entry counts).
- **PRE-HIRE** (cols R–AI): Offer/Disclosure, Arcoro Paperwork Sent, EE Code Recorded, Arcoro Complete, Onboarding Email, Background Results, OSHA Card (info-only), 10-Panel Drug Screen, GC Orientation, IT Needs, Vehicle Needs, Passed MVR, T-Shirt, Gloves, Conversion?, Translator?, Onboarding Location, Internal New Hire Email → name shows **RED** until all done.
- **ONBOARDING** (AJ–AM): Drug Screen Results, Complete in Onboarding, E-Verify, Docs Scanned → **YELLOW**.
- **POST-HIRE** (AN–AQ): Push to CoreHR, Spectrum, EN, Email to Shelly → tracked but doesn't gate the name color.
- Excel serial dates; "Z"-prefixed EE CODEs = CPR/contractor-style codes; rows deleted from Excel should mean *removed*, handled as soft-archive.

## 4. Users & permissions

| Persona | Need |
|---|---|
| HR/onboarding admin (Tangie, Brittany) | See mirrored status, keep editing Excel, run sync manually |
| Platform admin (Brian) | Cron Manager control, field mapping, error triage |
| Safety/ops leadership | Read dashboards — stage counts, upcoming onboardings |
| Everyone else | **No access** — this is HR data |

⚠ **PII boundary:** phone, personal email, drug-screen, background, and MVR results are sensitive. `newHires` docs default to admin+HR-role read. A sanitized projection (name, position, jobsite, stage — no PII) can back public dashboards later; decide per-field visibility before exposing anything wider.

## 5. Functional requirements

### 5.1 Data model

**`newHires/{hireId}`** — one doc per person, keyed by EE CODE where present (else `ln_<last>_<first>_<hireDate>` surrogate):

| Field | Source | Notes |
|---|---|---|
| `eeCode`, `firstName`, `lastName`, `position`, `location`, `supervisor`, `jobsite`, `source`, `fee`, `phone`, `email` | cols B–Q | direct map |
| `onboardingDate`, `hireDate`, `day60Date`, `day90Date`, `month6Date` | cols D–H | Excel serial → Date |
| `sheet` | tab name | `mc` / `other` / `cpr` — provenance |
| `checklist` | cols R–AQ | object: `{ stepKey: { value, done } }` — `done` computed per HOW TO rules (Y/REHIRE; any-entry for size/translator fields) |
| `stage` | derived | `pre-hire` / `onboarding` / `post-hire` / `complete` — same gate logic as name colors |
| `missing` | derived | `{preHire, onboarding, postHire}` counts — matches MASTER LIST "left" columns |
| `archived` | | set when row disappears from Excel |
| `syncedAt`, `rowHash` | | sync bookkeeping; rowHash skips no-change writes |

**`syncRuns/{runId}`** — `{ job, startedAt, finishedAt, status, created, updated, skipped, archived, errors[] }` — audit trail per run.

**`cronJobs/{jobId}`** — `{ key, name, description, intervalMinutes, enabled, endpoint, nextRunAt, lastRunAt, lastStatus, lastError, runCount, consecutiveFailures }` — the Cron Manager's registry. The new-hire sync is `cronJobs/new-hire-sync`; existing scheduled routes get registered too.

### 5.2 Fetching the workbook — three paths, in preference order

| Path | How | Blocker |
|---|---|---|
| **A. Graph application access** (preferred) | `Files.Read.All` app perm → `GET /drives/{driveId}/items/{itemId}/content` w/ client-credentials | Needs **admin consent** (Clay Williams IT — same gate as the Graph email/calendar project) |
| **B. Delegated refresh token** | Brian consents once (Files.Read); server stores refresh token in env/Key Vault, redeems per run | Works today without IT; dies if Brian's account changes |
| **C. Manual upload fallback** | Admin uploads the .xlsx in the Cron Manager; same sync pipeline runs on the bytes | Zero blockers; not scheduled — keeps feature usable while A/B is pending |

The sync *pipeline* (parse → diff → upsert → run record) is identical for all three — only the fetch step differs. Build C first so the feature works end-to-end immediately; A activates when consent lands.

### 5.3 Sync pipeline (per run)

1. Fetch xlsx bytes (path A/B/C).
2. Parse the three tracker tabs; skip formula tabs (MASTER LIST, REPORTING).
3. For each data row: normalize → compute `done` flags + `stage` → hash.
4. Upsert by `eeCode`/surrogate key; `rowHash` match = skip write.
5. Rows in DB but absent from sheet → `archived: true` (never hard-delete).
6. Write `syncRuns` record; update `cronJobs.last*` fields.
7. Surface failures as job error + toast-style alert in Cron Manager.

### 5.4 Cron Manager (Admin section)

- **Where:** Admin → "Cron Manager" nav item.
- **Job list:** name, description, schedule (e.g. "every 60 min"), last run (relative time + status badge), next run, consecutive-failure indicator.
- **Controls per job:** Enable/disable toggle · interval editor · **Run now** · expandable run history (`syncRuns`-style records: counts, duration, error detail).
- **New-hire section:** last sync stats (created/updated/skipped/archived), manual-upload dropzone (path C), link to a hires view.
- **Dispatcher:** `GET /api/cron/dispatch` guarded by `CRON_SECRET` (same pattern as the existing reconcile cron). Hermes/ACA cron calls it every 5 min; it runs jobs whose `nextRunAt` has passed, serialized with a per-job lock so overlapping ticks can't double-run (learned from the LMS import dupe incident).
- Registration: `new-hire-sync` plus existing jobs (module-builds reconcile, EOS2 checks, weekly digest, cert-tracker run) seeded into `cronJobs` so everything's visible in one place.

### 5.5 Presentation (v1, minimal)

- Cron Manager shows sync results; a read-only **New Hires** view (admin/HR) lists stage, missing-counts, and checklist grid per person — the Spreadsheet-view component from Projects is reusable.
- Dashboard widgets/notifications ("X hires stuck in pre-hire >7 days") — v2, flagged in open questions.

## 6. Technical notes

- Parser: jszip (already used by `import-planning.mts`), no new dependency. Extract it into `lib/xlsx.ts` shared by both.
- All sync writes go server-side (Admin SDK now; Cosmos façade later — write through `lib/cosmos/store` when DATA_BACKEND flips).
- Firestore rules: `newHires` + `syncRuns` + `cronJobs` = admin-read/write (HR role when it exists); mirrors `platformSettings` sensitivity.
- Rate: 425 rows is tiny — full-file diff every run is fine; no delta needed.
- Cron trigger today = Hermes container cron (already calls reconcile w/ CRON_SECRET). ACA scheduled jobs are the cleaner long-term trigger — note as an option.

## 7. Rollout phases

| Phase | Scope |
|---|---|
| **P1** | `lib/xlsx.ts`, `newHires`/`syncRuns`/`cronJobs` schemas + rules, sync service, manual-upload path (C) |
| **P2** | `/api/cron/dispatch`, Cron Manager UI, job registration, run-now, enable/disable |
| **P3** | SharePoint fetch — delegated token (B) for live daily sync; Graph app path (A) when IT consents |
| **P4** | New Hires read view, stage dashboard, optional notifications |

## 8. Open questions (for the chat)

1. **Access:** who besides admins reads `newHires`? An `hr` role doesn't exist — create one, or keep it admin-only for now?
2. **Graph:** is delegated-token (B) acceptable short-term, or is the app-consent (A) request already moving with Clay?
3. **Keys:** EE CODE is the natural key but ~rows can be blank/Z-prefixed — is Name+OnboardingDate an acceptable fallback surrogate, or is there a better identifier (Arcoro ID)?
4. **Deletes:** when a row leaves Excel (moved to Archive tabs or removed), should the platform archive or keep-as-history? I've assumed archive.
5. **Write-back:** ever want checklist Y's pushed from platform → Excel? (v1 assumes never — read-only mirror.)
6. **Frequency:** hourly default OK? The file only changes when HR edits.
7. **teamMembers link:** should complete new hires auto-create/promote into `teamMembers`, or stay a separate staging collection?
8. **Which existing jobs** should appear in Cron Manager v1? (I listed 4-5 candidates.)

## 9. Success metrics

- Sync runs unattended ≥ daily with <1% failure
- Platform `newHires` stage counts equal the sheet's REPORTING tab (spot-check weekly)
- Zero PII leakage: `newHires` reads return 403 for non-admin/HR
- Cron Manager shows every scheduled job and its last outcome in one screen
