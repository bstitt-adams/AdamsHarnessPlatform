# Adams Platform

**Adams Electric — Build Trust Through Performance**

A modern **Next.js 16** internal business and AI operations platform built for **Adams Electric** (`https://adams-electric.com`), unifying process discovery interviews, versioned solution specifications, standardized Solution App Workspaces, **AdamsBrain / GBrain** knowledge repositories, **Hermes Agent** integration, **Adams University (LMS)**, and **Mission Critical Safety** operations.

- **Production URL:** `https://adams-platform.delightfulground-f63f4c08.eastus2.azurecontainerapps.io` (Azure Container Apps)
- **GitHub Repository:** `https://github.com/bstitt-adams/AdamsHarnessPlatform`

---

## Core Architecture & Enhancements

### 1. Public & Internal AI Process Discovery (`/interview` & `/portal/solutions`)
- **Unauthenticated & Portal Process Interviews**: Any Adams Electric team member can select a department (`Safety`, `Preconstruction`, `Project Delivery`, `Service`, `Finance`, `People & Culture`) and complete a guided AI requirements interview covering 15 structured operational topics (`Trigger`, `Frequency`, `Current steps`, `Actors`, `Systems`, `Copied data`, `Pain points`, `Desired process`, `Notifications`, `Completion evidence`, `Timing & escalation`, `Exceptions`, `Compliance`, `Integrations`, `Human approvals`).
- **Multi-Format Attachment Upload & AI Spreadsheet/Document Analysis**: Upload **Excel (`.xlsx`, `.xls`, `.csv`)**, **PowerPoint (`.pptx`, `.ppt`)**, **Word (`.docx`, `.doc`)**, **Adobe PDF (`.pdf`)**, **Markdown (`.md`)**, and **Text (`.txt`)** files at the start of or during any interview. Automatically extracts worksheet names, column headers, Excel formulas, and slide text, asks targeted follow-up questions on how the spreadsheet or document works, and maps spreadsheet columns into the generated specification's `dataEntities`.
- **Versioned Solution Specifications**: Completed interviews generate SHA-256 hashed, versioned specifications (`solutionSpecifications`) with department owner review and approval workflows.

### 2. Standardized Solution App Interface (`/portal/modules/[slug]`)
Every Interview Idea to Solution automatically provisions a full **Solution App Workspace** featuring:
- **Live Data Metrics Dashboard**: Configurable KPI cards (total items, active/open count, completion rate %, overdue items, and custom AI-defined metrics).
- **AI Recommended Charts & Graphs**: Interactive Recharts visualizations (`bar`, `line`, `pie`, `area`) with an inline AI prompt bar to generate new charts on the fly.
- **Global Search & Filterable Table**: Instant search across all fields, notes, tags, extended attributes, and IDs, plus per-column filters and customizable visible columns.
- **Item Detail Pages (`/portal/modules/[slug]/records/[id]`)**: Dedicated detail view storing extended fields not shown in the summary table (root cause, resolution notes, external PO/ticket references, custom key-value attributes, tags, and timestamped activity comments).
- **Solution App Settings & API (`/portal/modules/[slug]/settings`)**:
  - Toggle visible table columns
  - Customize metrics and charts using natural-language AI prompts
  - Configure event triggers (`record_created`, `record_updated`, `status_completed`, `overdue`) and AI automations/notifications (In-App, Telegram, Microsoft Teams, or outbound Webhooks)
  - Generate authenticated external REST API keys (`X-API-Key`) for `GET / POST /api/public/modules/[slug]`

### 3. AdamsBrain & GBrain Knowledge Hub (`/portal/admin/adams-brain` & `/portal/adams-brain`)
Built around the [`garrytan/gbrain`](https://github.com/garrytan/gbrain) opinionated agent knowledge architecture:
- **4-Step Data Import & Hermes Storage Wizard**: Guided wizard to select or create a repository, upload files (`.pdf`, `.docx`, `.md`, `.txt`, `.csv`, `.json`), paste structured SOP/FAQ entries, import across 8 live Adams Platform datasets (`Approved Solution Specifications`, `Solution Module Schemas`, `Live Solution Module Records`, `Company Safety Calendars`, `Assigned User Assets`, `Workforce Training & Certifications`, `Command Control Opportunities & Projects`, `Platform System Documentation`), and compile `RESOLVER.md` + `HERMES_MEMORY.json` directly into the Hermes Harness.
- **Interactive Multi-Repository Chat**: Switch between individual repositories or **"All Active Repositories"** global search mode, ask broad or specific questions with cited source cards, or click **"Ask About This Source"** from the Stored Sources explorer.
- **In-App GBrain Page Authoring**: Author structured Markdown pages (`sop`, `faq`, `module_reference`, `entity`, `document`) with YAML frontmatter, **`## Compiled Truth`**, and append-only **`## Timeline & Evidence`**.
- **GitHub GBrain Sync & `RESOLVER.md` Generation**: Compile all indexed sources into `garrytan/gbrain` folder layout with an auto-generated `RESOLVER.md` index and sync to GitHub or download as a bundle.
- **Hermes Agent REST / MCP Endpoint (`/api/public/gbrain`)**: Exposes per-repository `X-API-Key` endpoints for querying and writing GBrain pages, and automatically grounds answers in Portal Q&A, **Telegram**, and **Microsoft Teams**.
- **Bot knowledge module (`company-knowledge`)**: Telegram/Teams users can ask "what does the handbook say about X" — the bot maps the question to `queryAnyActiveBrain` and replies with a cited answer. Flagged `allUsers` so every Teams user can query it. (Company handbooks currently live in the `company-handbooks` repository — 300 indexed chunks.)

### 4. My Mission Critical (User-Scoped Workspace)
Located at the top of the left portal navigation, automatically filtered to the signed-in user (or the currently masqueraded user):
- **My Tasks & MindChuk Feed (`/portal/my-tasks` & `/portal/mindchuk-clone`)**: Implements **MindChuk — For Minds That Never Turn Off** (`https://mindchuk.com/`). Instant brain-dump capture for tasks, notes/thoughts, ideas, saved links (`https://...`), Base64 photo/file attachments, and scheduled reminders with auto-extracted `#hashtags`, interactive `#tag` filter cloud, Pinning, Convert-to-Task, Mark Done / Reopen / Delete, Feed vs. Table view toggle, and automatic sync to the **Adams Master Calendar**.
- **My Assets (`/portal/my-assets`)**: View assigned equipment (`laptop`, `cell phone`, `ipad`, `vehicle`, `hotspot`, or custom asset types). Every row is clickable into a **detail dialog** covering device details (manufacturer, model, serial, IMEI, carrier, plan), assignment history, purchase & lifecycle dates, and a **Source of Information** section — Jamf Pro / NinjaOne remote record (name, ID, link status, last sync result) or workbook import provenance (workbook, sheet, row, label). A **Source column** shows the same provenance as badges inline. **Admin / SuperAdmin-only Controls** allow assigning assets to any user and modifying the list of tracked asset types.
- **My Training and Certs (`/portal/my-training`)**: Upload training or certification attachment artifacts in **Base64 format** (`userTrainingCerts`) with credential metadata and a **required Expiration Date**, track `Active / Expiring Soon / Expired` status badges, preview/download artifacts inline, and automatically sync completion & expiration dates to the **Adams Master Calendar**.
- **My Calendar (`/portal/my-calendar`)**: Personal tasks + an **Outlook calendar overlay** — the member's Exchange `calendarView` via their stored delegated Graph token (`Calendars.ReadWrite`, auto-refresh; token lookup falls back across `firebaseUid`/`authUid`/`entraOid`). Outlook events render as blue read-only chips alongside platform tasks with a show/hide toggle; unconnected members get a Connect CTA through the OAuth flow.
- **My Orders (`/portal/my-orders`)**: Personal material and equipment order requests and delivery tracking, plus a **Receipts** tab fed by the email receipt-import pipeline (see [Receipt Import](#receipt-import--mailbox--userreceipts) below) — each member can opt their own mailbox in and pick who their receipts are shared with; supervisors get an aggregated **Team Receipts** view.
- **My Ideas (`/portal/my-ideas`)**: Submit process improvement ideas and track personal AI solution interviews.

### 5. Mission Critical Operations
- **Multi-Site Bilingual Safety Calendar (`/safety-calendar` & `/calendar-admin`)**: English/Spanish jobsite safety office TV display calendars (Conover NC, Charlotte NC, Southern Virginia, Charleston SC, Greenville SC) with PIN protection.
- **Adams University (`/academy` & `/portal/admin/academy`)**: Electrical construction training catalog, course management, workshops with registration + calendar invites, learner tracking, and branded completion certificates.
- **Jobsite Map (`/portal/jobsite-map`)**: Leaflet map over the `officeLocations` collection with type-colored pins (jobsite/office/warehouse/prefab/healthcare), click-to-popup high-level info (address, site contact, status), searchable side list with fly-to, and admin add/edit/delete with server-side OSM Nominatim geocoding (manual lat/lng override). Also queryable from the bots (`jobsites` module).
- **Hardhat QR Codes (`/portal/admin/hardhat-qr`)**: Per-member scannable badges linking to the mobile worker profile — issue/rotate/revoke tokens, audit-printed events, and a **printable 5″×5″ badge page** (`/portal/admin/hardhat-qr/print/[id]`) laid out for cutting and taping to a hardhat.
- **Certification Tracker (`/portal/admin/academy/certificates`)**
- **Vehicle Inspection (`/portal/vehicle-inspection`)**
- **Safety Request Box (`/portal/safety-request-box`)**
- **Order Tracking (`/portal/order-tracking`)**
- **MindChuk Clone (`/portal/mindchuk-clone`)**

### 6. Admin, Security, & Masquerading Controls
- **Live User & Role Masquerading**: Admins and SuperAdmins can preview the entire platform as any active Adams Electric Team Member or role (`SuperAdmin`, `Admin`, `Team Member`, `Affiliate`, `Consultant`) from the top header, sidebar footer, or **Settings → Feature Visibility** without signing out.
- **Role-Based Feature Visibility (`/portal/settings?tab=visibility`)**: Toggle any sidebar section or admin menu item on or off per role.
- **Left Navigation Quick Search**: Real-time filter input at the top of the left sidebar that searches across all navigation items and auto-expands matching sections.
- **Team Members & Auth Sync (`/portal/admin/team-members`)**: One-click synchronization between auth accounts (Microsoft Entra SSO + Firebase Authentication) and `teamMembers` records — Entra sign-ins auto-link to the member record via `entraOid` backfill on first login — plus direct creation of new users + Team Member profiles. Each record supports **`alternateNames`** ("Also Known As") — admin-declared nicknames/alternate full names that make Jamf/NinjaOne owner matching decisive (see [Jamf Pro and NinjaOne Asset Integrations](#jamf-pro-and-ninjaone-asset-integrations)).
- **New-Hire Pipeline (`/portal/new-hires`)**: Live view of the 2026 NEW HIRES workbook — every tracked hire as a `teamMembers` record with onboarding stage, open checklist items, and hire dates. Admins can upload the workbook manually, hit Sync Now (Graph pull), or rely on the 5-minute `new-hire-sync` cron job; PII checklist steps live in an admin-only subcollection. See [New-Hire Pipeline](#new-hire-pipeline--workbook--teammembers-sync).
- **Platform Development Tracker (`/portal/admin/platform-development`)**: SuperAdmin module for logging platform engineering tasks, hours, connected systems, and AI capabilities, with on-demand and automated Friday 6:00 PM Base64 PDF executive reports stored in Postgres.
- **Asset Manager (`/portal/admin/asset-manager`)**: Local equipment inventory and assignment lifecycle with OAuth-backed Jamf Pro and NinjaOne synchronization, provider CRUD capability tests, remote asset links, bidirectional sync, and actionable target-platform remediation errors.
- **Unified Integrations Hub (`/portal/settings?tab=integrations`)**:
  - **LLM Configuration**
  - **Hermes Integration** (Local `http://127.0.0.1:8642` or Remote HTTPS tunnel)
  - **AdamsBrain (GBrain)**
  - **Telegram via Hermes** (with multi-user Hermes access management)
  - **Microsoft Teams via Hermes** (with Bot Framework verification and multi-user Hermes access management)

---

## Tech Stack

- **Framework:** Next.js 16 (App Router, Turbopack)
- **Language:** TypeScript (Strict Mode)
- **Database:** **Azure Database for PostgreSQL Flexible Server** used as a document store — a single `documents(collection, id, data jsonb)` table behind a drop-in Firestore-API compatibility layer (`lib/db/`). Firebase Firestore retained as a runtime-selectable fallback (`DATA_BACKEND`).
- **Authentication:** **Microsoft Entra ID SSO** (MSAL public-client PKCE, linked to `teamMembers` via `entraOid`) + Firebase Authentication — server accepts either token type.
- **Storage:** Firebase Storage (Azure Blob migration planned — Phase 5)
- **AI & Agent Runtime:** Hermes Agent (`/v1/chat/completions` & `/v1/runs`), GBrain Knowledge Engine, OpenAI / Anthropic compatible providers
- **UI & Charts:** Tailwind CSS v4, Radix UI / shadcn/ui, Recharts, Lucide Icons
- **PDF Generation:** `jsPDF`

---

## Data Layer — Postgres as a Document Store

The platform migrated from Firestore to **Azure PostgreSQL** without changing application code. Instead of normalizing ~90 collections into relational tables, Postgres is used as a **NoSQL document store**: a single table `documents(collection text, id text, data jsonb)` (+ GIN index on `data`). The Firestore-shaped API the codebase already calls is preserved by a compatibility layer in `lib/db/`:

| Piece | Role |
|---|---|
| `lib/db/types.ts` | `PgTimestamp`, `serverTimestamp`/`increment`/`arrayUnion`/`arrayRemove`/`deleteField` sentinels |
| `lib/db/serialize.ts` | Wire format — timestamps as `{"__ts": ms}` (keeps jsonb ordering correct), sentinels as `{"__op": ...}` |
| `lib/db/server.ts` | `pgStore` — wheres → JSONB operators, `FOR UPDATE` transactions, deepMerge, `Filter.or` groups |
| `lib/db/client-shim.ts` | Drop-in `firebase/firestore` replacement for browser code → routes through `/api/data/*` |
| `lib/db/admin-shim.ts` | Drop-in `adminDb` replacement for server code → `pgStore` directly (incl. `getAll(...refs)` parallel doc-gets; missing docs → `exists === false`) |
| `lib/db/access-rules.ts` | Server-side port of `firestore.rules` (default-deny, incl. subcollection patterns) |
| `app/api/data/[...path]/route.ts` | Universal document gateway — enforces access rules on every client read/write |

All ~170 call-site files import from the shims instead of `firebase/firestore` / `firebase-admin`; `lib/firebase.ts` and `lib/firebase-admin.ts` route `db`/`adminDb` to Postgres or Firestore by env:

- `DATA_BACKEND=postgres|firestore` — server-side selector (Container App env)
- `NEXT_PUBLIC_DATA_BACKEND` — client-side selector (baked into the bundle at build)
- Per-browser override: `localStorage.adams_data_backend = "postgres" | "firestore"`

Realtime `onSnapshot` degrades to 8-second polling on Postgres. Client-side `runTransaction` is not supported — transactions must live in API routes (Postgres `FOR UPDATE`).

**Firestore data migration:** `scripts/migrate-firestore-to-pg.mjs` recursively copies every collection/subcollection with idempotent upserts — safe to re-run to catch deltas:

```bash
node scripts/migrate-firestore-to-pg.mjs --dry-run   # preview
node scripts/migrate-firestore-to-pg.mjs             # migrate
node scripts/migrate-firestore-to-pg.mjs --verify    # reconcile counts
```

Schema: `database/schema-documents.sql` (applied to `adams-platform-pg.postgres.database.azure.com`, PG 16, eastus2). Indexes: `documents_data_gin` (GIN on `data`), `documents_collection_id`, and `documents_collection_created_at` on `(collection, data->'createdAt' DESC, id)` — keeps `orderBy('createdAt')` list queries index-served as collections grow.

---

## Authentication — Entra SSO + Firebase

Two identity providers are accepted simultaneously; the server resolves either token type to a `teamMembers` record:

- **"Sign in with Microsoft"** (`/sign-in`) — `@azure/msal-browser` public-client SPA flow (PKCE, no client secret) against the `Adams Platform` app registration (`6792a3d3-…`, tenant `140fce1c-…`, in the Adams Electric tenant). The app reg already defines all 7 platform app roles. On first Entra sign-in, `/api/auth/sync-team-member` links the Entra `oid` to the member record (`entraOid` backfill) — subsequent logins resolve directly.
- **Firebase email/password** — retained for accounts not yet on Entra; `verifyIdToken` as before.

Client data requests carry whichever token is present (Firebase first, Entra fallback — `lib/db/client-shim.ts`); `lib/auth/server-auth.ts` (`requireUser`) resolves the actor's uid/email/role/teamMemberId/departmentIds used by the access-rules gateway.

---

## New-Hire Pipeline — Workbook → `teamMembers` Sync

Keeps the `2026 NEW HIRES _.xlsx` tracker (OneDrive/SharePoint) mirrored into Postgres. **Strictly one-way** — the platform never writes back to the workbook; the sheet is the source of truth for tracked fields.

**Parsing** (`lib/new-hires/parse.ts` + `lib/xlsx.ts`, zero-dependency xlsx reader): reads the three tracker tabs (`MC AEC New Hires`, `All Other AEC New Hires`, `CPR New Hires`) — computed tabs (MASTER LIST, REPORTING, archives) are skipped. Columns are matched by **header name** (layouts differ per tab; owner prefixes like `(Tangie)`/`(Holly)` are stripped). Any non-blank cell that isn't an explicit not-done marker (`N`, `REQUESTED`, `ORDERED`, `UNSENT`, …) counts as done — the tracker uses `Y`, `REHIRE`, `N/A`, `Complete`, `Sent`, confirmation numbers.

**Stage** = the phase after the last fully-complete phase (`pre-hire → onboarding → post-hire → complete`). A blank gate cell in an earlier phase while a later phase is all-done is a **tracking gap** — surfaced as "open items" counts on the member, not their pipeline position. Duplicate workbook rows sharing an identity (eeCode or `last_first_hiredate` surrogate) are reported in `stats.duplicates`; last row wins.

**Sync** (`lib/new-hires/sync.ts`): match chain `onboardingSyncKey → eeCode → emailPrimary → create`. Writes only whitelisted fields (`firstName`, `lastName`, `title`, `location`, `eeCode`, `mobile`, `emailPrimary`, status, `onboardingSummary`) — never touches role/avatar/departments, and never downgrades a member whose status was manually set to `active`. Status lands as `onboarding` (in-flight) or `pending` (all steps done). Rows that vanish from the workbook → `archived` on their detail doc. The full checklist + PII (drug screen, background, MVR, sizes, IT/vehicle needs) goes to `teamMembers/{id}/onboarding/detail` — **admin-only** per access rules; the member doc carries only a sanitized `onboardingSummary`. Everything is idempotent via `rowHash` — unchanged rows cause zero writes.

**Triggers:**

| Path | Route | How |
|---|---|---|
| Manual upload | `POST /api/admin/new-hires/sync` (admin, multipart `file`) | Upload button on `/portal/new-hires` — works today, no Graph dependency |
| Sync Now | `POST /api/admin/new-hires/sync` (admin, no body) | Pulls the workbook via Graph `Files.Read.All`, runs the same sync |
| Cron | `GET /api/cron/new-hire-sync` (`Bearer CRON_SECRET`) | `new-hire-sync` job in Cron Manager, **every 5 min**, `enabled` — logs Graph-fetch errors until consent lands, then self-heals |

**Graph fetch** (`lib/new-hires/fetch.ts`): app-only token via `GRAPH_TENANT_ID`/`GRAPH_CLIENT_ID`/`GRAPH_CLIENT_SECRET` (the `AdamsPlatform-ReceiptImport` app reg). Locate the workbook by `NEW_HIRES_SHARE_URL` (share link → driveItem via the Graph `shares` API) or `NEW_HIRES_DRIVE_ITEM=driveId:itemId`.

**Activating automated sync** (one-time):
1. IT grants admin consent for `Files.Read.All` on `AdamsPlatform-ReceiptImport` (already declared alongside `Mail.Send`).
2. Set `NEW_HIRES_SHARE_URL` (or `NEW_HIRES_DRIVE_ITEM`) as a Container App env var.
3. Cron picks it up within 5 minutes; Sync Now works immediately.

Pipeline UI (`/portal/new-hires`, featureKey `newHires` — admin-gated by default): stage summary cards, in-flight/completed/archived filters, search, open-item flags per phase, checklist detail drawer (admin), last-sync status line.

---

## Receipt Import — Mailbox → `userReceipts`

Per-employee opt-in pipeline that harvests purchase receipts from Outlook inboxes into `userReceipts` (surfaced on **My Orders → Receipts**).

**Detection & extraction** (`app/api/cron/receipt-import/route.ts`): each run scans the last 36h of `inbox` for every `teamMembers` doc with `receiptSyncEnabled === true` (`?hours=N` overrides, capped at 30 days). Keyword heuristics (receipt, invoice, order confirmation, …) pick candidates, then the full message yields merchant (sender name/domain), amount (labelled-total regexes), category (fuel/meals/tools/materials/travel/office rules), payment method (card last-4, cash, check), optional jobsite match against active project names, and tags (`email-import`, category, sender domain, `YYYY-MM`). Image/PDF attachments are stored base64 (650 KB/file, 800 KB/message caps). Dedupe by `sourceMessageId` — safe to re-scan overlapping windows; backfill scripts can page the whole mailbox when needed.

**Access** uses app-only client credentials — `GRAPH_TENANT_ID`/`GRAPH_CLIENT_ID`/`GRAPH_CLIENT_SECRET` with **`Mail.Read` application permission** (the `AdamsPlatform-ReceiptImport` app reg). `RECEIPT_IMPORT_FOLDER` overrides the folder; `RECEIPT_IMPORT_USER_EMAIL` forces a single mailbox (testing).

**Sharing & supervisors** (`GET|PATCH /api/me/receipt-sync`): members toggle their own import and pick `receiptShareWith` member IDs — `teamMembers` is admin-write, so this self-service route scopes writes to the caller's own doc. A **"Shared with me"** tab appears for share recipients; members flagged `isSupervisor` (checkbox on the member record) get the **"Team Receipts"** aggregated view — every sharer's receipts in one table plus per-member totals. Supervisors share their own receipts onward through the same picker.

**Scheduling**: registered as the `receipt-import` job in Cron Manager (4h cadence) — runs on the standard `Bearer CRON_SECRET` convention with run history.

---

## Getting Started

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables (`.env.local`)

```env
NODE_ENV=development

# Firebase Client SDK
NEXT_PUBLIC_FIREBASE_API_KEY=...
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=adamselectharnessplatform.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=adamselectharnessplatform
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=adamselectharnessplatform.firebasestorage.app
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=...
NEXT_PUBLIC_FIREBASE_APP_ID=...

# Firebase Admin SDK (either inline JSON, file path, or client email + private key)
FIREBASE_PROJECT_ID=adamselectharnessplatform
FIREBASE_CLIENT_EMAIL=firebase-adminsdk-...@adamselectharnessplatform.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"

# PostgreSQL document store (primary backend)
DATABASE_URL=postgres://<user>:<pass>@adams-platform-pg.postgres.database.azure.com/postgres?sslmode=require
DATA_BACKEND=postgres            # server-side selector; omit/=firestore to run on Firestore
NEXT_PUBLIC_DATA_BACKEND=postgres # client-side selector (baked into the bundle)

# Microsoft Entra SSO (MSAL public client — app reg 6792a3d3-…, tenant 140fce1c-… — Adams Electric tenant)
NEXT_PUBLIC_ENTRA_TENANT_ID=140fce1c-c1c0-4115-9067-8ebe0b1fed62
NEXT_PUBLIC_ENTRA_CLIENT_ID=6792a3d3-b6b2-4b93-b5fc-67cc5a82a125

# Microsoft Graph — transactional email, receipt import (Mail.Read app), file sync (Files.Read.All app)
GRAPH_CLIENT_ID=...
GRAPH_CLIENT_SECRET=...
GRAPH_TENANT_ID=140fce1c-...
PLATFORM_SENDER_EMAIL=jeffreyallen@adams-electric.com

# Hermes Agent (Local or Remote)
HERMES_API_URL=http://127.0.0.1:8642
HERMES_API_KEY=your-hermes-api-server-key
HERMES_MODEL=hermes-agent

# Optional: OpenAI & Cron Secret for Weekly Development PDF Reports
OPENAI_API_KEY=sk-...
CRON_SECRET=your-cron-secret

# Optional server-side asset integration fallbacks (the Asset Manager UI can
# also store these securely in platformSecrets/platformSettings)
JAMF_BASE_URL=https://your-tenant.jamfcloud.com
JAMF_CLIENT_ID=your-jamf-client-id
JAMF_CLIENT_SECRET=your-jamf-client-secret
NINJAONE_REGION=app
NINJAONE_CLIENT_ID=your-ninjaone-client-id
NINJAONE_CLIENT_SECRET=your-ninjaone-client-secret
```

### 3. Apply the Postgres Schema & Migrate Data

```bash
# Create the documents table + GIN index (once per database)
psql "$DATABASE_URL" -f database/schema-documents.sql

# Copy Firestore → Postgres (idempotent; re-run any time to catch deltas)
node scripts/migrate-firestore-to-pg.mjs
node scripts/migrate-firestore-to-pg.mjs --verify

# Optional: seed core departments, team members, safety calendars, and academy data
npm run seed:firebase:all
```

Access control is code, not a deploy artifact — `lib/db/access-rules.ts` is the
server-side port of `firestore.rules`, enforced by the `/api/data/*` gateway.

### 4. Start Development Server

```bash
npm run dev
```

Open `http://localhost:3000`.

---

## Connecting Local Hermes Agent

1. In your local Hermes `.env` (`~/.hermes/.env` or `C:\Users\<User>\AppData\Local\hermes\.env`), enable the OpenAI-compatible API server:
   ```env
   API_SERVER_ENABLED=true
   API_SERVER_KEY=adams-hermes-secret-2026
   ```
2. Start or restart the Hermes gateway:
   ```bash
   hermes gateway restart
   ```
   Hermes will listen on `http://127.0.0.1:8642`.
3. In Adams Platform, open **Settings → Integrations → Hermes Integration** (`/portal/settings?tab=hermes`), set the URL and `API_SERVER_KEY`, click **Test Hermes**, and save.

---

## Hermes in Docker (local) and Azure Container Apps (remote)

Settings → Integrations → Hermes controls which Hermes container the platform
targets: **Local Hermes (Docker)**, **Remote Hermes (Azure)**, or
**Environment variables**. Pick a mode, click **Save Settings** (or **Test
Hermes**, which also persists on success) — the switch applies to every Hermes
feature (interviews, module builds, certification tracker, brain sync, asset
suggestions).

The card shows the server-resolved active endpoint (`Active: Docker (local) —
localhost:8000`), per-endpoint reachability via **Check both endpoints**
(non-destructive ping of local + remote), a shared **Model**/**API key**
(stored server-side in `platformSecrets/hermes`), and an optional **Build
workspace path** that overrides `HERMES_BUILD_WORKSPACE` for module builds.

### Local Docker

```bash
# Set your Hermes image, then start
HERMES_IMAGE=<your-hermes-image> docker compose up -d hermes
```

- Default local URL: `http://localhost:8000` (port via `HERMES_PORT`).
- Build workspace: `./hermes-workspace` on the host mounts to `/workspace` in
  the container (`HERMES_WORKSPACE_HOST_PATH` to change). If you set a Build
  workspace path in Settings, use the container path (`/workspace`).
- Local mode only works while the app runs on the same machine. If the app
  itself runs in Docker, use `http://host.docker.internal:8000`.

### Azure Container Apps (remote)

```bash
az group create -n adams-hermes-rg -l eastus
az containerapp env create -n adams-hermes-env -g adams-hermes-rg -l eastus
az containerapp create \
  -n adams-hermes -g adams-hermes-rg \
  --environment adams-hermes-env \
  --image <your-hermes-image> \
  --ingress external --target-port 8000 \
  --secrets hermes-api-token=<key> \
  --env-vars HERMES_API_TOKEN=secretref:hermes-api-token
# Prints an FQDN like https://adams-hermes.<id>.eastus.azurecontainerapps.io
```

Paste that FQDN as the **Remote URL** in Settings → Hermes, choose **Remote
Hermes (Azure)**, click **Test Hermes**, then Save.

> **Production note:** the Azure Container Apps deployment cannot reach `localhost` on your
> dev machine — production must use Remote (Azure) or Environment mode.

---

## Deploying the Web App to Azure Container Apps

The production web app runs as the `web` container of the `adams-platform`
Container App (`rg-adams-platform`), alongside the `hermes` sidecar. The image
is built in the cloud with ACR Tasks — no local Docker required — from the
repo `Dockerfile` (Next.js `standalone` output, enabled by `NEXT_OUTPUT=standalone`).

```bash
# ACR lives in the "Adam's Electric" subscription; the Container App in "Azure subscription"
az account set -s e851fe88-1b07-4fb7-925b-1fc3a1925aac        # Adam's Electric

TAG=$(date +%Y%m%d-%H%M)
# All NEXT_PUBLIC_* values (Firebase web config, Entra, DATA_BACKEND) are baked
# into the Dockerfile ENV — no build-args needed. NEXT_PUBLIC_APP_URL is the
# only remaining build-arg and can be omitted.
az acr build -r adamselectricacr -t adams-web:$TAG \
  https://github.com/bstitt-adams/AdamsHarnessPlatform.git#main
az acr task list-runs -r adamselectricacr --top 1 -o table   # wait for Succeeded

az account set -s 293286c8-db91-4f2b-9667-2bd8fdfc062a        # Azure subscription
az containerapp update -n adams-platform -g rg-adams-platform \
  --container-name web \
  --image adamselectricacr.azurecr.io/adams-web:$TAG
```

- `--container-name web` is **required** — the app has two containers (`web` + `hermes`).
- **Use a fresh tag every deploy.** `az containerapp update --image …:same-tag` is a
  template no-op — no new revision, old image keeps running. If you must reuse a
  tag, follow with `az containerapp revision restart -n adams-platform -g rg-adams-platform --revision <name>`.
- Server secrets (Firebase Admin, Jamf, NinjaOne, Hermes, `CRON_SECRET`,
  `DATABASE_URL` via the `database-url` secret) are Container App secrets injected
  at runtime — never baked into the image.
- `.dockerignore` excludes `.env*` — `.env.local` never reaches the build context;
  that's why the Firebase/Entra `NEXT_PUBLIC_*` config is baked into the Dockerfile.
- On Windows, log streaming from `az acr build` can crash with a `charmap`
  encoding error when Next.js prints `▲`; the cloud build keeps running. Use
  `--no-logs` and poll `az acr task list-runs`, or set `PYTHONIOENCODING=utf-8`.
- The app runs in multiple-revision mode: the previous revision stays active at
  0% traffic for instant rollback via `az containerapp ingress traffic set`.
- **Rollback to Firestore:** redeploy the `pg-dualrun` image (or set
  `DATA_BACKEND=firestore` on the `web` container) — no rebuild needed since
  both backends ship in the same image. Per-browser override:
  `localStorage.adams_data_backend = "firestore"`.

---

## Jamf Pro and NinjaOne Asset Integrations

The Asset Manager can link local `userAssets` records to Jamf Pro and NinjaOne, pull vendor inventory into Adams Platform, push local updates, and use the safest vendor-supported lifecycle for retirement.

### Jamf Pro OAuth setup

1. In Jamf Pro, create an API client or API role/client credential for Adams Platform.
2. Grant the privileges required for the object types you intend to sync:
   - Computers: read/create/update/delete computer inventory
   - Mobile devices: read/update mobile-device inventory; create/delete depend on the tenant's supported API workflows
   - User/location assignment fields used for ownership updates
3. In **Asset Manager → Jamf and NinjaOne Integrations**, enter the tenant URL, OAuth client ID, and client secret.
4. Click **Test**, then **Check CRUD**. If a privilege or endpoint is unavailable, the result lists the target-platform corrections required.

### NinjaOne OAuth setup

1. In NinjaOne, create an **API Services** machine-to-machine application.
2. Enable the **Client Credentials** grant.
3. Enable **Monitoring** for reads and **Management** for writes.
4. Select the correct region and save the one-time client secret securely.
5. In **Asset Manager → Jamf and NinjaOne Integrations**, enter the region, client ID, client secret, and optional organization/location/role IDs.
6. Click **Test**, then **Check CRUD**.

NinjaOne managed devices are normally created by agent enrollment and are retired through decommission rather than hard delete. Unmanaged ITAM records provide the closest full create/read/update/delete lifecycle.

### Sync and lifecycle behavior

- **Pull Assets** imports or matches remote records by serial number, asset tag, or identifier.
- **Push Assets** updates a linked remote record or creates/links a vendor-supported record when available.
- Asset detail pages expose remote links, per-record push/pull, unlink, and a safe retirement action.
- Sync runs and remediation errors are stored in `assetSyncRuns`; remote links are stored in `assetExternalLinks`.
- Secrets stay server-side in `platformSecrets` or server environment variables and are never returned to the browser.

### Remote-owner → team member matching (`lib/asset-integrations/member-match.ts`)

Inbound sync assigns each remote device to a `teamMembers` record in three tiers:

1. **Exact email** — `ownerEmail` equals `emailPrimary`/`emailSecondary` → `matched`.
2. **Strong fuzzy name** — token + bigram similarity handling "Last, First" order, middle initials, suffixes, and a built-in nickname table (`jeff→jeffrey`, `bill→william`, …). Auto-links only when the top candidate is `strong` (score ≥ 0.85) **and** beats the runner-up by ≥ 0.15 — ties and near-misses stay `unmatched` and surface in the MDM search UI for review rather than guessing.
3. **`alternateNames` (decisive)** — admins declare secondary names on the member record ("Also Known As" on the member form). An exact alternate-name hit scores **1.4**, an exact primary-name hit **1.2** — declared aliases always outrank heuristic ties (e.g. duplicate member records that both plausibly match "Jeff Allen").

Optional Hermes AI rerank (`aiRecommendMembers`) reorders the top heuristic candidates when configured; the feature never depends on it.

---

## License

Proprietary — **Adams Electric Company** (`https://adams-electric.com`)
