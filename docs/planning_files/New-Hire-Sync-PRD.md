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
- G1 — Every new hire becomes a **`teamMembers` record** — one people list, no separate new-hires silo. Their onboarding state lives on the member doc.
- G2 — A **Cron Manager** admin section shows all scheduled jobs: next/last run, outcome, enable/disable, interval, and Run-now.
- G3 — Sync is a **one-way push** (Excel → database): idempotent, never loses data; deletes/archival in Excel are handled deliberately (soft-archive, not silent deletion).
- G4 — Sensitive fields (drug screen, background, MVR) are access-controlled, not broadly readable.

**Non-goals (v1)**
- Bidirectional sync — explicitly deferred. v1 pushes spreadsheet → database only; platform→Excel write-back is a later exploration (it must respect formula columns and the "paste values only" discipline in HOW TO).
- Replacing the workbook. The Excel stays the system of record for HR data entry.
- Auto-creating portal sign-in accounts for new hires.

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

⚠ **PII boundary:** phone, personal email, drug-screen, background, and MVR results are sensitive. the `onboarding` block on member docs carries drug-screen/background/MVR data. Default: admin/HR-only access via a guarded subcollection (see open-Q1); a sanitized projection (name, position, jobsite, stage — no PII) can back wider dashboards later.

## 5. Functional requirements

### 5.1 Data model

**`teamMembers/{memberId}`** — hires upsert into the existing member record. One people list: synced hires appear in Team Members, projects, and assignment pickers automatically.

| teamMembers field | Spreadsheet source | Notes |
|---|---|---|
| `firstName`, `lastName`, `emailPrimary`, `mobile` | cols B, C, P, Q | direct map |
| `title` | Position (col J) | e.g. "E-1 Electrician" |
| `eeCode` *(new field)* | EE CODE (col I) | dedupe key when present; "Z"-prefixed contractor codes kept verbatim |
| `onboarding` *(new sub-object)* | everything else | see below |
| `status` | derived | `"onboarding"` until stage=complete → `"active"` (new status value; existing members untouched) |
| `role` | | default `"team"` for synced hires |
| `departmentIds`/location/jobsite | cols K, M | mapped to workforceDepartments/businessUnit names where they exist |

**`onboarding` sub-object** (namespaced so it can't collide with member fields):

| Field | Source | Notes |
|---|---|---|
| `sheet` | tab | `mc` / `other` / `cpr` — provenance |
| `onboardingDate`, `hireDate`, `day60`, `day90`, `month6` | cols D–H | Excel serial → Date |
| `supervisor`, `jobsite`, `source`, `fee` | cols L–O | |
| `checklist` | cols R–AQ | `{ stepKey: { value, done } }` — `done` computed per HOW TO rules (Y/REHIRE; any-entry for size/translator) |
| `stage` | derived | `pre-hire` / `onboarding` / `post-hire` / `complete` — same gate logic as name colors |
| `missing` | derived | `{preHire, onboarding, postHire}` counts — matches MASTER LIST "left" columns |
| `itNeeds`, `vehicleNeeds`, `tshirt`, `gloves`, `translator` | cols AA–AG | structured extras also mirrored into `checklist` |
| `archived` | | set when the row disappears from Excel (member doc itself is never deleted) |
| `syncedAt`, `rowHash` | | bookkeeping; rowHash skips no-change writes |

**Matching/dedupe:** upsert by `eeCode` → `emailPrimary` → surrogate key `ln_<last>_<first>_<hireDate>` stored in `onboarding.syncKey`. Existing members whose email matches a hire row get the `onboarding` block attached rather than a duplicate created — the merge keeps platform-entered fields the sheet doesn't own (avatar, auth uids, departmentIds, role).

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
4. Upsert into `teamMembers` by `eeCode` → `emailPrimary` → `onboarding.syncKey`; `rowHash` match = skip write. Sheet-owned fields only — never touches avatar/auth/role/departments on an existing member.
5. Member docs with `onboarding` whose row disappeared → `onboarding.archived: true` (never hard-delete).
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

- Cron Manager shows sync results; the Team Members directory gains an **Onboarding** filter/column (stage badge + missing-counts) and each member card shows the checklist grid — no separate list, it's the same people view.
- Dashboard widgets/notifications ("X hires stuck in pre-hire >7 days") — v2, flagged in open questions.

## 6. Technical notes

- Parser: jszip (already used by `import-planning.mts`), no new dependency. Extract it into `lib/xlsx.ts` shared by both.
- All sync writes go server-side (Admin SDK now; Cosmos façade later — write through `lib/cosmos/store` when DATA_BACKEND flips).
- Firestore rules: `syncRuns` + `cronJobs` = admin-read/write. `teamMembers` uses existing rules (authed read, admin write) — **but** the `onboarding` block carries sensitive data (drug screen, background, MVR) which member-read currently exposes to all portal users. Mitigation: move sensitive steps to a `teamMembers/{id}/onboarding` subcollection with admin-only rules, OR keep on-doc and accept portal visibility until field-level rules land. Decision needed (open-Q1).
- Rate: 425 rows is tiny — full-file diff every run is fine; no delta needed.
- Cron trigger today = Hermes container cron (already calls reconcile w/ CRON_SECRET). ACA scheduled jobs are the cleaner long-term trigger — note as an option.

## 7. Rollout phases

| Phase | Scope |
|---|---|
| **P1** | `lib/xlsx.ts`, `teamMembers.onboarding` + `syncRuns`/`cronJobs` schemas + rules, sync service, manual-upload path (C) |
| **P2** | `/api/cron/dispatch`, Cron Manager UI, job registration, run-now, enable/disable |
| **P3** | SharePoint fetch — delegated token (B) for live daily sync; Graph app path (A) when IT consents |
| **P4** | Team Members onboarding view (filter, stage badges, checklist grid), optional notifications |

## 8. Open questions (for the chat)

**Answered:**
- ~~teamMembers link~~ → hires upsert into `teamMembers` directly (per Brian); one people list.
- ~~Write-back~~ → v1 is one-way push Excel → DB; bidirectional is a later exploration.

**Open:**
1. **PII exposure:** `teamMembers` is readable by every signed-in user, but drug-screen/background/MVR fields are sensitive. Options: (a) `teamMembers/{id}/onboarding` subcollection with admin-only rules — cleanest; (b) sensitive steps live on-doc but a sanitized public projection is what non-admin readers should see (needs per-field enforcement — rules can't do that); recommend **(a)**.
2. **Graph:** is delegated-token (B) acceptable short-term, or is the app-consent (A) request already moving with Clay?
3. **Keys:** EE CODE is the natural key but ~rows can be blank/Z-prefixed — is `emailPrimary` → Name+OnboardingDate surrogate an acceptable fallback chain, or is there a better identifier (Arcoro ID)?
4. **Deletes:** row leaves Excel → `onboarding.archived` flag on the member (assumed; the member record itself stays).
5. **Frequency:** hourly default OK? The file only changes when HR edits.
6. **Existing jobs in Cron Manager v1:** reconcile, eos2-checks (if kept), weekly-digest, cert-tracker — anything else?
7. **Status field:** new `status: "onboarding"` on members → active when stage=complete. OK to add the status value?

## 9. Success metrics

- Sync runs unattended ≥ daily with <1% failure
- Platform member `onboarding.stage` counts equal the sheet's REPORTING tab (spot-check weekly)
- Zero PII leakage: onboarding detail reads return 403 for non-admin/HR
- Cron Manager shows every scheduled job and its last outcome in one screen
