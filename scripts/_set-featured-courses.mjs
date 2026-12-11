import { readFileSync } from "node:fs";
for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z_0-9]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const { initializeApp, cert } = await import("firebase-admin/app");
const { getFirestore, FieldValue } = await import("firebase-admin/firestore");
initializeApp({
  credential: cert({
    projectId: process.env.FIREBASE_PROJECT_ID,
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    privateKey: (process.env.FIREBASE_PRIVATE_KEY || "").replace(/\\n/g, "\n"),
  }),
});
const db = getFirestore();

const FEATURED = [
  "fallprotection",
  "fall-protection-training-2023-rev-1-english",
  "electrical-safety-english-rev-1",
  "6hr-new-hire-orientation-2026",
];

const snap = await db.collection("lms_courses").get();
let done = 0;
for (const d of snap.docs) {
  const c = d.data();
  if (FEATURED.includes(c.slug)) {
    await d.ref.update({ isFeatured: true, updatedAt: FieldValue.serverTimestamp() });
    console.log(`featured  ${c.slug}  (${c.title})`);
    done++;
  }
}
console.log(`done=${done}`);
