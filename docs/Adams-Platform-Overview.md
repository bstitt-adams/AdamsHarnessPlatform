# Adams Platform — Product Overview

**Build Trust Through Performance**

The Adams Platform is Adams Electric's internal business operations and AI platform — a single, unified system where the company captures how work actually gets done, turns that knowledge into working software, and runs day-to-day operations across Safety, Projects, People, and Business Development.

Instead of information scattered across spreadsheets, email threads, shared drives, and disconnected SaaS tools, the platform gives every employee one place to work: their tasks, their training, their assets, their orders — and gives leadership one place to see: projects, pipeline, certifications, safety, and the health of the business.

---

## What It Is

A Next.js web application, hosted on Azure Container Apps, that combines:

- **An internal portal** for every Adams Electric employee — role-based, personalized, mobile-friendly
- **An AI-powered process discovery engine** that turns employee interviews into working departmental applications
- **A knowledge hub (AdamsBrain)** that grounds AI agents in real company data and documentation
- **An operations layer** covering safety calendars, learning/training, asset management, orders, and workforce records
- **A business development suite** covering customers, deals, opportunities, proposals, and networking

The platform is built to grow: when a department needs a new tool, the AI interview process produces a spec, and the platform provisions a full working app — dashboard, data tables, automations, and API — without writing new code for each use case.

---

## The Big Ideas

The platform was built on six simple ideas about how Adams should use software and AI.

### 1. Every employee knows how their job really works

- The people who do the work every day understand it best.
- The platform interviews them with simple questions about how they get things done.
- Their answers are turned into a plan for a real working app.
- The hard part was never writing the code — it was getting people to explain what they need.

### 2. Every type of data lives in one place

- Each kind of information gets one official home, one owner, and an update schedule.
- Spreadsheets are fine for sending data in — but they are never the official record.
- A report by itself is not enough.
- Every important date or deadline becomes a task assigned to a real person.

### 3. Company knowledge is built like a product

- AdamsBrain collects company know-how into organized libraries.
- Every fact lists where it came from and the proof behind it.
- New hires and AI tools read from the same libraries.
- People and AI always get the same correct answer.

### 4. AI agents are treated like employees

- AI agents use the platform the same way people do.
- They follow the same rules and permissions.
- Every action they take is logged.
- An agent can never do something a person in that role could not do.

### 5. Apps share data instead of hoarding it

- Before a new app is built, the platform checks if an existing app should be improved instead.
- Apps link to shared records — like customers and team members — instead of keeping separate copies.
- Each new app makes all the others more useful.

### 6. Adams owns the platform

- The platform runs on systems that Adams controls.
- There is no per-person fee, so everyone can use it.
- New features are whatever Adams needs next, in order.
- What was built here can be reused for other companies too.

---

## Feature Areas

### 1. My Mission Critical — Personal Workspace

Every employee gets a personal dashboard scoped to them:

| Feature | What it does |
|---|---|
| **My Tasks / MindChuk Feed** | Brain-dump capture for tasks, notes, ideas, links, and photos with `#hashtags`, reminders, pinning, and feed/table views — "for minds that never turn off" |
| **My Training & Certs** | Personal certification wallet — upload credential documents, track Active / Expiring Soon / Expired status, auto-synced to the company calendar |
| **My Assets** | See assigned equipment — laptops, phones, iPads, vehicles, hotspots. Click any asset for full details (specs, assignment history, purchase/warranty dates) plus a **Source** view showing where the record came from — Jamf Pro/NinjaOne sync link status or the workbook it was imported from |
| **My Calendar** | Personal tasks plus an **Outlook overlay** — connect Microsoft 365 once and Exchange events appear read-only alongside platform tasks |
| **My Orders** | Personal material and equipment order requests and delivery tracking, plus a **Receipts** tab — the platform can scan a member's own mailbox for purchase receipts (opt-in), and members choose who their receipts are shared with |
| **My Ideas** | Submit process-improvement ideas and launch personal AI solution interviews |

### 2. AI Process Discovery → Working Apps

The platform's signature capability:

- **Guided AI interviews** (`/interview`, public or in-portal) walk any team member through 15 structured operational topics — triggers, actors, systems, pain points, desired process, compliance, integrations
- **File intelligence** — upload Excel, PowerPoint, Word, PDF files during the interview; the AI reads formulas and column headers and asks targeted follow-ups
- **Versioned specifications** — completed interviews produce SHA-256-hashed, versioned solution specs with department owner approval workflows
- **Auto-provisioned Solution Apps** — each approved spec becomes a live workspace (`/portal/modules/[slug]`) with:
  - KPI dashboard with configurable metrics
  - AI-recommended charts plus a natural-language prompt bar to generate new ones
  - Global search, column filters, customizable table views
  - Record detail pages with activity comments, tags, and extended fields
  - Event triggers and automations (in-app, Telegram, Teams, webhooks)
  - Authenticated REST API keys for external systems

**Benefit:** a department goes from "we track this in a spreadsheet" to a governed, searchable, automated application — without a development queue.

### 3. AdamsBrain — Company Knowledge Engine

Built on the `garrytan/gbrain` knowledge architecture:

- **Guided import wizard** — pull documents, SOPs, and live platform datasets (specs, module records, safety calendars, certifications, projects, system docs) into structured knowledge repositories
- **Multi-repository chat** — ask questions across all repos or one, with cited source cards
- **Structured page authoring** — SOP, FAQ, module-reference, and entity pages with `Compiled Truth` and append-only `Timeline & Evidence` sections
- **GitHub sync** — compile repos into the gbrain layout with auto-generated `RESOLVER.md`
- **Hermes Agent endpoint** — REST/MCP access so AI agents answer grounded in real company data, not guesses

**Benefit:** institutional knowledge stops living in individuals' heads. New hires and AI agents query the same source of truth.

### 4. Mission Critical Operations

| Surface | Purpose |
|---|---|
| **Projects** | Full project workspace — team assignment with management-prioritized search, file attachments, milestones, items, budgets, customer/vendor linking; cards support direct **Mark as Completed** |
| **Jobsite Map** | Interactive map of offices, warehouses, prefab sites, and active jobsites — color-coded by type, click a pin for address/site-contact details; admins add or re-geocode locations inline |
| **Command Center** | Cross-module operational view — tasks, rocks, meetings, and status in one place |
| **Tasks & Meetings** | Traction-style to-dos and meeting tracking tied to accountability |
| **Safety Request Box** | Field-to-office safety issue intake and tracking |
| **Hardhat QR Codes** | Scannable QR badges linking to each worker's mobile profile (certs, emergency contact) — admins issue/rotate/revoke codes and print a cut-and-tape 5″ badge |
| **Safety Calendars** | Bilingual (EN/ES) jobsite TV displays for Conover, Charlotte, Southern Virginia, Charleston, Greenville — PIN-protected |
| **Vehicle Inspection** | Fleet inspection records |
| **Order Tracking** | Company-wide material/equipment order visibility |
| **Document Library** | Centralized document storage |
| **Bug Tracker** | Internal issue reporting feeding platform improvement |

### 5. Adams University

- **Course catalog** — electrical construction training with module progression
- **Workshops** — scheduled sessions with capacity-limited registration and email confirmations including calendar (.ics) invites
- **Admin course management** — content, enrollment, and learner tracking
- **Certification tracker** — completion certificates and expiry monitoring
- Ties into each user's *My Training* wallet and the Master Calendar

### 6. Business Development Suite

- **Customers & Deals** — account records and deal pipeline tracking
- **Opportunities & Proposals** — pursuit management from lead to bid
- **Agreements & DocuSeal** — contract tracking and e-signature integration
- **Affiliate Networking** — referral partner relationship management
- **Apollo & Supplier Search** — prospecting and vendor discovery
- **LinkedIn Content** — content planning and publishing workflow
- **GoHighLevel** — CRM/marketing platform connectivity

### 7. Workforce & Onboarding

- **Team Members directory** — 200+ employee records with avatars, titles, departments, contact info, "Also Known As" alternate names (used to match Jamf/NinjaOne device owners like "Jeff Allen" → Jeffrey Allen), and auth account sync (Microsoft Entra SSO + Firebase)
- **New-hire pipeline** (`/portal/new-hires`) — the 2026 NEW HIRES Excel tracker mirrored into `teamMembers` records: 400+ hires with live onboarding stage (pre-hire → onboarding → post-hire → complete), open checklist items, hire dates, and a per-hire checklist detail view. Syncs one-way from the workbook via manual upload, Sync Now, or a 5-minute cron job pulling through Microsoft Graph; sensitive steps (drug screen, background, MVR) live in an admin-only subcollection
- **Availability & AI Workforce** — scheduling and agent-assistance surfaces
- **Password management** — admins can trigger reset emails directly from member records

### 8. Admin & Governance

- **Role masquerading** — admins preview the platform as any user or role without signing out
- **Feature visibility controls** — toggle nav sections per role (SuperAdmin, Admin, Team Member, Affiliate, Consultant)
- **Asset Manager** — equipment lifecycle with Jamf Pro / NinjaOne bidirectional sync; inbound sync auto-assigns devices to members by exact email or strong name match, with admin-declared alternate names breaking ties
- **Email receipt import** — a scheduled job scans opted-in mailboxes (Microsoft Graph) for purchase receipts, extracts merchant/amount/category, stores the attachment, and dedupes per message; members flagged **supervisor** get an aggregated Team Receipts view
- **Platform Development Tracker** — engineering hours, connected systems, weekly executive PDF reports
- **Backups** — data export and restore tooling
- **System Docs** — in-platform technical documentation
- **Cron Manager** (`/portal/admin/cron-manager`) — central control for all scheduled syncs and jobs: intervals, manual runs, failure tracking, and run history

### 9. AI Agent Layer (Hermes)

- **Hermes Agent runtime** — local or remote agent endpoint powering chat, automations, and tool execution
- **Telegram & Microsoft Teams** — bot integrations managed through the portal, with per-user access control
- **Unified Integrations Hub** — LLM provider config, Hermes, AdamsBrain, and messaging connections in one settings surface

---

## What It Delivers

The big ideas above pay off in concrete, day-to-day outcomes:

**One login, one place to work.** Tasks, training, assets, orders, safety, pipeline, and documents live in one portal — no more hunting across spreadsheets and inboxes.

**Days, not quarters, from idea to app.** A department describes its process in an interview and gets a working, governed application — with dashboards, automations, and an API — instead of a ticket in a development queue.

**Compliance without chasing paper.** Certifications expire visibly on calendars and as assigned tasks, safety calendars run on jobsite TVs in two languages, and training artifacts attach directly to the employee record.

**Leadership sees the real business.** Projects, deals, development velocity, and workforce status — measurable, current, and exportable as executive reports.

**AI that actually knows Adams.** Agents answer from the same compiled knowledge base and live data that people use — grounded answers with citations, not confident guesses.

**An asset that appreciates.** Every interview captured, every spec approved, every module launched adds permanent capability to a platform Adams owns outright.

---

## Roles & Access

| Role | Access |
|---|---|
| **SuperAdmin** | Full platform, development tracker, all admin surfaces |
| **Admin** | Team management, academy admin, asset manager, masquerading, feature visibility |
| **Team Member** | Personal workspace, assigned modules, safety tools, learning academy |
| **Affiliate / Consultant** | Scoped access to relevant modules (e.g., networking, proposals) |
| **Client / Safety** | Targeted surfaces (safety requests, client-facing views) |

Roles are enforced server-side by the `/api/data` access-rules gateway (`lib/db/access-rules.ts`, ported from the former `firestore.rules`) — visibility toggles are convenience, not the security boundary.

---

## Where It's Going

- **Azure-native data — live.** The platform runs on **Azure PostgreSQL Flexible Server** as a JSONB document store (a drop-in Firestore-API compatibility layer kept app code unchanged; `DATA_BACKEND` can still fall back to Firestore). **Microsoft Entra SSO is live** — "Sign in with Microsoft" links employees to their `teamMembers` record automatically.
- **File storage to Azure Blob** — uploads currently on Firebase Storage migrate next, then Firebase dependencies are removed entirely.
- **Automated new-hire sync activation** — the pipeline is live via manual upload; the 5-minute cron job turns on automatically once IT grants `Files.Read.All` consent and the workbook share link is configured
- **MCP integration** — a dedicated MCP server exposing platform tools to AI agents under the same authorization model
- **Deeper Microsoft 365 integration** — Teams, SharePoint, and Graph-driven automations as Entra rollout completes

*For the technical architecture, see `README.md`. For the migration plan, see `docs/planning_files/Azure-Migration-Plan.md`.*
