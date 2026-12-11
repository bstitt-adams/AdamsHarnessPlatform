/**
 * One-off: seed the Cron Manager registry (cronJobs collection).
 * Idempotent — skips keys that already exist. Run: node scripts/_seed-cron-jobs.mjs
 */
import { readFileSync } from "node:fs";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z_0-9]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}

const { initializeApp, cert } = await import("firebase-admin/app");
const { getFirestore, Timestamp } = await import("firebase-admin/firestore");

initializeApp({
  credential: cert({
    projectId: process.env.FIREBASE_PROJECT_ID,
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    privateKey: (process.env.FIREBASE_PRIVATE_KEY || "").replace(/\\n/g, "\n"),
  }),
});
const db = getFirestore();
const NOW = Timestamp.now();

const JOBS = [
  {
    key: "receipt-import",
    name: "Mailbox Receipt Import",
    endpoint: "/api/cron/receipt-import",
    intervalMinutes: 1440,
    description: "Scans Brian's inbox for receipt emails; imports details + attachments into Receipts.",
  },
  {
    key: "module-build-scheduled",
    name: "Module Build Scheduler",
    endpoint: "/api/adams-harness/modules/scheduled",
    intervalMinutes: 60,
    description: "Runs scheduled Adams Harness module builds.",
  },
  {
    key: "module-builds-reconcile",
    name: "Module Builds Reconcile",
    endpoint: "/api/adams-harness/module-builds/reconcile",
    intervalMinutes: 120,
    description: "Reconciles module build records with their actual status.",
  },
  {
    key: "certification-tracker",
    name: "Certification Tracker",
    endpoint: "/api/admin/certification-tracker/run",
    intervalMinutes: 1440,
    description: "Daily certification expiry sweep + renewal notifications.",
  },
];

for (const job of JOBS) {
  const ref = db.collection("cronJobs").doc(job.key);
  const snap = await ref.get();
  if (snap.exists) {
    console.log(`skip  ${job.key} (exists)`);
    continue;
  }
  await ref.set({
    id: ref.id,
    ...job,
    enabled: true,
    runningSince: null,
    nextRunAt: null,
    lastRunAt: null,
    lastStatus: null,
    lastError: "",
    lastRunSummary: "",
    runCount: 0,
    consecutiveFailures: 0,
    createdAt: NOW,
    updatedAt: NOW,
  });
  console.log(`seed  ${job.key} → ${job.endpoint} (${job.intervalMinutes}m)`);
}
console.log("done");
