/**
 * One-off: apply the Dec 10 "Jeff Allen Request List" updates to the Projects
 * module. Updates existing planning-import projects and creates project
 * entries for requests with no match. Idempotent: new projects are matched
 * by name before insert. Run: node scripts/_update-projects-dec10.mjs
 */
import { readFileSync } from "node:fs";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z_0-9]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}

const { initializeApp, cert } = await import("firebase-admin/app");
const { getFirestore, Timestamp } = await import("firebase-admin/firestore");

const pk = (process.env.FIREBASE_PRIVATE_KEY || "").replace(/\\n/g, "\n");
initializeApp({
  credential: cert({
    projectId: process.env.FIREBASE_PROJECT_ID,
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    privateKey: pk,
  }),
});
const db = getFirestore();
const ORG = "Adams Electric — Mission Critical Safety";
const NOW = Timestamp.now();
const D = (iso) => Timestamp.fromDate(new Date(iso + "T00:00:00Z"));

// ---- Updates to existing projects (matched by name) -----------------------
const UPDATES = [
  {
    name: "Certification Expiry & Renewal Engine",
    jeffRequestIds: [1, 32],
    note: "Dec 10 (#1, #32): self-service cert tracker is built — needs data. Re-import MissionCriticalCertification_Tracker_Current (shared Dec 1), then verify records with Jeff (some stale, e.g. his renewed CPR/first aid). Finish the missing-artifact check. Reporting: add an 'expiring soon' view and saved queries by site and cert type — Joy wants real-time reporting.",
  },
  {
    name: "Hard Hat QR Badges",
    jeffRequestIds: [2],
    note: "Dec 10 (#2): built — needs data. Fill in from the cleaned roster and cert data. Only safety reps should see emergency contacts (#17). Joy is especially keen on this.",
  },
  {
    name: "JJ Keller Awareness Training Cycle",
    jeffRequestIds: [4, 5, 6],
    note: "Dec 10 (#4): in progress — first Adams-branded course = Jeff's Fire Extinguisher Use (deck, quiz, answer key, trainer guide sent Dec 1); still owed 10–15 JJ Keller PowerPoints. (#5) sourcing not started: compare per-seat cost + API access for LearnUpon sandbox (OSHA 10/30, NFPA 70E, CPR), 360 Training API and SCORM vendors; determine what makes an online NFPA 70E course legitimate. (#6) completion sync is BLOCKED — JJK API returns employees/groups only; ask JJK to expose completion data, confirm Adams' tier (Enterprise vs Advanced Plus), interim: import exported reports (~900 course credits).",
  },
  {
    name: "Safety Request Inbox",
    jeffRequestIds: [8, 9],
    note: "Dec 10 (#8): built — demo pending with Jeff and Betty Jean (stops duplicate orders like the $30K of fall protection already on site). (#9) jobsite needs notebook folded in — show how MindChuk/Tasks covers per-site needs so superintendent requests aren't lost in texts.",
  },
  {
    name: "Vehicle Inspections & Fleet Tracking",
    jeffRequestIds: [11, 27],
    note: "Dec 10 (#11): built — needs data; waiting on Jeff for 5 vehicles, driver names and VINs; 200+ vehicles on the road untracked today. (#27) NEW: vehicle servicing process via Enterprise Fleet Management — not started; reply to Jeff, ask how servicing is requested/tracked today and whether Enterprise offers an API or export. Build alongside #11.",
  },
  {
    name: "Site Assignment & Orientation",
    jeffRequestIds: [14],
    note: "Dec 10 (#14): not started — generalize Jeff's QTS CLT1 DC4 bilingual orientation email with HammerTech steps for other people; second step (Good Guy letter, HammerTech registration, orientation request) should be handed off; add DLR CLT13 online orientation. Needs Jeff to demo the second step first.",
  },
  {
    name: "People Data Merge & Cleanup",
    jeffRequestIds: [15, 17],
    note: "Dec 10 (#15): in progress — Jeff's employee list received Dec 10; load Mission Critical employees with Adams email addresses and use for #1, #2, #11; Clay suggests linking to Spectrum later for auto-updates on hire/termination. (#17) restricted personal fields not started: emergency contact, birthdays, vehicle license plates, optional photo — visible only to safety reps and HR via permission toggles.",
  },
  {
    name: "Onboarding Checklist Workflow",
    jeffRequestIds: [16],
    note: "Dec 10 (#16): not started — full lifecycle new-hire → separation replacing Brittany's departure emails; pre-hire/onboarding/post-hire steps plus weekly new-hire counts by field division; Joy wants real-time. Next: run AI Interview on 'copy for Brian.xlsx' and '2026 NEW HIRES_.xlsx'; add separation step that updates roster, assets and access.",
  },
  {
    name: "Mass Texting & Emergency Alerts",
    jeffRequestIds: [19],
    note: "Dec 10 (#19): Brittany asked via Jeff (Dec 3) — 'Can Brian put texting into the platform so I can text employees?' Not started; no reply sent to Jeff/Brittany yet.",
  },
  {
    name: "Adams Azure Migration & Ownership",
    jeffRequestIds: [21],
    note: "Dec 10 (#21): platform and AI harness now run entirely on Adams' Azure containers; login fixed Dec 10. Remaining: send Jeff the actual monthly cost (asked Nov 4; he's told Joy 'a couple hundred dollars' + Brian's part-time) and set up an Adams-domain subdomain.",
  },
  {
    name: "Microsoft Graph: Email & Calendar",
    jeffRequestIds: [22],
    note: "Dec 10 (#22): in progress — work through remaining email, calendar and Teams permissions with Clay; use the ATG call Brittany offered (Dec 3) if Clay can't grant. Needed for the weekday 7–8 AM expired-cert check and automations.",
  },
  {
    name: "Chat Data Access: Teams & Security Scoping",
    jeffRequestIds: [24],
    note: "Dec 10 (#24): not started — Leigh Pfeiffer raised data-security concerns about Telegram at the Nov 20 demo; notifications/chat should move to Microsoft Teams. Scope a Teams bot and collect Leigh's list of security questions.",
  },
  {
    name: "API & Integration Access",
    jeffRequestIds: [12],
    note: "Dec 10 (#12): asset manager — track devices by serial number, not person. NinjaOne API key works (Dec 3); finish read/write with Jamf and NinjaOne, then reconcile serials — Clay's list is out of date (still lists Mark Barron, left ~6 months ago).",
  },
  {
    name: "Order Tracking (My Orders)",
    jeffRequestIds: [33],
    note: "Dec 10 (#33): business card ordering trigger — Tangie orders by hand; a checkbox on the new-hire spreadsheet (or voice/chat request) should create the order and notify the fulfiller (e.g. Betty Jean). Map Tangie's current process in a #36 discovery session, then add a business-card model linked to each person.",
  },
  {
    name: "Missing Datasets",
    jeffRequestIds: [6],
    note: "Dec 10: inputs received — 14 bilingual QTS CLT1 DC4 AHA/JHA example forms (Dec 8, feeds #13) and Jeff's Mission Critical employee list (Dec 10, feeds #15). JJ Keller completions remain blocked — API returns employees/groups only.",
  },
];

// ---- New projects for requests with no matching project -------------------
const NEW = [
  {
    name: "Academy / LMS — Courses, Assignments & Training Matrix",
    jeffRequestIds: [3, 30, 31],
    status: "active",
    progress: 50,
    startDate: "2026-10-26",
    description:
      "Jeff #3/#30/#31. Assign classes (OSHA 10/30, NFPA 70E) to groups with due dates, track progress, land completion certs in the employee record. 118 courses already generated from Z: drive PowerPoints — fix self-enrollment (failed Dec 2 demo), review and categorize them. Wire assignments to My Tasks with deadline nags; Academy Admin shows enrollment, % complete, manager rollup and escalation email to Joy. Build Joy's training matrix: job title → required courses/certs, doubling as a promotion-readiness check.",
  },
  {
    name: "SiteDocs API Sync",
    jeffRequestIds: [7],
    status: "active",
    progress: 30,
    startDate: "2026-10-26",
    description:
      "Jeff #7. Platform becomes system of record and pushes status to SiteDocs via its API — corporate is keeping SiteDocs. In progress: Jeff emailed to ask what's needed (Dec 7). Next: Jeff emails account-manager@sitedocs.com to enable the Public API for Adams, then confirm it allows writes.",
  },
  {
    name: "Jobsite Map Dashboard",
    jeffRequestIds: [10],
    status: "planning",
    progress: 10,
    startDate: "2026-11-02",
    description:
      "Jeff #10 (Clay suggested). Dashboard map of Mission Critical jobsite locations and addresses. Build from the 6 sites Betty Jean sent: CLT 105 (Hamlet), CLT04 (Conover), AVC 43 & 44 (South Hill — could add 8–9 more buildings), AVC09 & 10 (La Crosse), DLR CLT13 (Charlotte), QTS CLT1 DC4 (York, SC). Confirm the list is complete.",
  },
  {
    name: "AHA / JHA Generator",
    jeffRequestIds: [13],
    status: "planning",
    progress: 15,
    startDate: "2026-10-26",
    description:
      "Jeff #13. Generate activity/job hazard analyses from a template plus past examples so only date, job name, number and location change per job. Examples in hand: 14 bilingual QTS CLT1 DC4 forms (JHA, confined space, energy isolation, fall protection, hot work, lifting, Lull and MEWP inspections; Dec 8) plus the M. C. Dean set on the Z: drive. Next: build the template and generator.",
  },
  {
    name: "Per-Person Language (English/Spanish)",
    jeffRequestIds: [18],
    status: "active",
    progress: 35,
    startDate: "2026-10-26",
    description:
      "Jeff #18. Each employee picks English or Spanish at login; platform shows content in that language — key question for Joy and Big Tony with Hispanic crews. Safety Calendar already bilingual. Next: profile language setting applied to training.",
  },
  {
    name: "Workflow Discovery Sessions",
    jeffRequestIds: [36],
    status: "planning",
    progress: 10,
    startDate: "2026-12-02",
    description:
      "Jeff #36. Capture end-to-end workflows and triggers from Tangie, Brittany and Betty Jean (day on site or AI Interview) so Jeff is out of the loop. Next: schedule a Friday session with Tangie, or send her an AI Interview link.",
  },
  {
    name: "Role-Based Views & 'View As' Switcher",
    jeffRequestIds: [28],
    status: "active",
    progress: 40,
    startDate: "2026-12-02",
    description:
      "Jeff #28. Switch between employees at bottom-left to preview each role's view. Basic team members see only their own items (My Tasks, My Assets, Training & Certs, My Ideas); 'My Orders' hidden for basic users (turned off during Dec 2 call). Permissions per feature via toggles. Next: finish team-member view; confirm each role's toggles with Jeff.",
  },
  {
    name: "Individual Logins & Admin Sign-in",
    jeffRequestIds: [26, 29],
    status: "active",
    progress: 60,
    startDate: "2026-12-02",
    description:
      "Jeff #26/#29. Each user needs their own login and role — Jeff had been using Brian's account and was denied Dec 7; login fixed Dec 10. Also add a clear 'Jeff's admin sign-in' button so he can reach Command Center unaided. Next: create separate accounts for Jeff and Betty Jean, retire the shared login, confirm the button on the new Azure URL.",
  },
  {
    name: "AI Interview",
    jeffRequestIds: [23],
    status: "active",
    progress: 70,
    startDate: "2026-10-26",
    description:
      "Jeff #23. Built — demo pending. Jeff wants to use it ASAP ('a thousand different things'), including voice while driving, with a YOLO mode to skip extra questions. Each interview produces a spec a person reviews before the module is built — Jeff insists on a 'human click.' Next: give Jeff access; add voice input and YOLO mode.",
  },
  {
    name: "Adams Brain Knowledge Base",
    jeffRequestIds: [34],
    status: "active",
    progress: 55,
    startDate: "2026-12-02",
    description:
      "Jeff #34. Built — needs data. Load Rumbix documentation and SOPs so employees can ask 'How do I fill out my timesheet?' or 'I lost my phone, what do I do?' without calling Jeff. Next: get the Rumbix docs and first SOPs from Jeff and HR and load them.",
  },
  {
    name: "Rollout Training Plan",
    jeffRequestIds: [37],
    status: "planning",
    progress: 10,
    startDate: "2026-12-02",
    description:
      "Jeff #37. Train before handover: a Mission Critical trainer ('T'), Betty Jean, each site's project admin and every safety manager, who then train their crews — Adams tends to use 20% of what it buys. Next: draft a short 'kindergarten-level' plan and materials in English and Spanish.",
  },
  {
    name: "Monthly Cost Receipts",
    jeffRequestIds: [25],
    status: "planning",
    progress: 5,
    startDate: "2026-11-04",
    description:
      "Jeff #25. Brian committed to emailing Jeff a platform-cost receipt each month and logging it in the platform. Next: set up a monthly receipt log.",
  },
  {
    name: "HR Dashboard Demo",
    jeffRequestIds: [20],
    status: "completed",
    progress: 100,
    startDate: "2026-11-17",
    description:
      "Jeff #20. Done — Brittany attended the Nov 20 demo; on Dec 8 Jeff walked Joy and Brittany through it again and Joy is 'hooked' after a 5-minute look Dec 4.",
  },
  {
    name: "Demo Deck for Jeff's Joy Meeting",
    jeffRequestIds: [35],
    status: "completed",
    progress: 100,
    startDate: "2026-12-02",
    description:
      "Jeff #35. Done — talking points and Adams Platform.pptx sent Dec 3 ('Slides and website login') so Jeff could walk Joy through the platform in 10–15 minutes.",
  },
];

// ---- Run ------------------------------------------------------------------
const projectsRef = db.collection("projects");
const byName = new Map();
for (const d of (await projectsRef.get()).docs) byName.set(d.data().name, d.id);

let updated = 0, created = 0, skipped = 0;

for (const u of UPDATES) {
  const id = byName.get(u.name);
  if (!id) { console.log("MISSING (update skipped):", u.name); skipped++; continue; }
  const snap = await projectsRef.doc(id).get();
  const desc = snap.data().description || "";
  if (desc.includes(u.note.slice(0, 30))) { console.log("already noted:", u.name); skipped++; continue; }
  await projectsRef.doc(id).update({
    description: desc + "\n\n" + u.note,
    jeffRequestIds: u.jeffRequestIds,
    updatedAt: NOW,
  });
  updated++;
  console.log("updated:", u.name);
}

for (const n of NEW) {
  const existing = byName.get(n.name);
  if (existing) { console.log("exists (skipped):", n.name); skipped++; continue; }
  const ref = projectsRef.doc();
  await ref.set({
    id: ref.id,
    name: n.name,
    description: n.description,
    organizationName: ORG,
    status: n.status,
    progress: n.progress,
    startDate: D(n.startDate),
    endDate: null,
    teamIds: [],
    milestones: [],
    milestonesCompleted: 0,
    milestonesTotal: 0,
    jeffRequestIds: n.jeffRequestIds,
    planningImport: true,
    createdAt: NOW,
    updatedAt: NOW,
  });
  created++;
  console.log("created:", n.name);
}

// Mark the JJ Keller item under Missing Datasets as blocked
const missing = byName.get("Missing Datasets");
if (missing) {
  const items = await projectsRef.doc(missing).collection("items").get();
  for (const it of items.docs) {
    if (/JJ Keller completions/i.test(it.data().title || "")) {
      await it.ref.update({
        sourceStatus: "Blocked — JJK API lacks completion data",
        boardStatus: "blocked",
        "fields.Notes": "API returns employees/groups only. Ask JJK to expose completions; confirm tier (Enterprise vs Advanced Plus). Interim: import exported reports.",
      });
      console.log("item blocked:", it.data().title);
    }
  }
}

console.log(`\nDone: ${updated} updated, ${created} created, ${skipped} skipped.`);
