import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}

const FILES: { path: string; title: string }[] = [
  { path: "C:/Users/BrianStitt/Downloads/Adams Electric Company Field Handbook.pdf", title: "Adams Electric Company Field Handbook" },
  { path: "C:/Users/BrianStitt/Downloads/Adams Electric Company Admin Handbook.pdf", title: "Adams Electric Company Admin Handbook" },
];

const { adminDb, adminStorage } = await import("../lib/firebase-admin");
const { getDb } = await import("../lib/adams-harness/server-store");
const { COLLECTIONS } = await import("../lib/schema");
const { extractText, ingestSource, logicalKeyFor, findSourceByLogicalKey, nextSourceVersion, sanitizeFileName, sha256Hex, classifyUpload } = await import("../lib/adams-brain/ingestion");
const { Timestamp } = await import("../lib/db/admin-shim");

const BRAIN_ID = "company-handbooks";

// --- create the brain if missing ---
const brainRef = getDb().collection(COLLECTIONS.ADAMS_BRAINS).doc(BRAIN_ID);
const brainSnap = await brainRef.get();
let brain: any;
if (!brainSnap.exists) {
  const now = Timestamp.now();
  brain = {
    id: BRAIN_ID,
    name: "Company Handbooks",
    description: "Adams Electric field and admin handbooks — company policies, procedures, and reference material.",
    departmentId: "people",
    ownerIds: ["tm-brian-emory-stitt"],
    audience: "department",
    isActive: true,
    createdByUid: "ingest-script",
    createdAt: now,
    updatedAt: now,
  };
  await brainRef.set(brain);
  console.log("created brain:", BRAIN_ID);
} else {
  brain = { id: brainSnap.id, ...brainSnap.data() };
  console.log("brain exists:", brain.name);
}

for (const { path, title } of FILES) {
  const buffer = readFileSync(path);
  const checksum = sha256Hex(buffer);
  const logicalKey = logicalKeyFor(brain.id, title);
  const existing = await findSourceByLogicalKey(brain.id, logicalKey);
  const active = existing.find((s) => s.status === "ready" || s.status === "processing");
  if (active && active.checksum === checksum) {
    console.log("SKIP (unchanged):", title);
    continue;
  }
  const sourceId = randomUUID();
  const version = await nextSourceVersion(brain.id, logicalKey);

  let storagePath: string | undefined;
  if (adminStorage) {
    try {
      storagePath = `adams-brains/${brain.departmentId}/${brain.id}/${sourceId}/${sanitizeFileName(title + ".pdf")}`;
      await adminStorage.bucket().file(storagePath).save(buffer, { contentType: "application/pdf" });
    } catch (e) {
      console.log("storage save skipped:", e instanceof Error ? e.message.slice(0, 120) : e);
      storagePath = undefined;
    }
  }

  const now = Timestamp.now();
  const source: any = {
    id: sourceId,
    brainId: brain.id,
    departmentId: brain.departmentId,
    type: "upload",
    title,
    logicalKey,
    version,
    status: "processing",
    checksum,
    storagePath,
    contentType: "application/pdf",
    originalName: path.split("/").pop(),
    textLength: 0,
    chunkCount: 0,
    createdByUid: "ingest-script",
    createdAt: now,
    updatedAt: now,
  };
  await getDb().collection(COLLECTIONS.BRAIN_SOURCES).doc(sourceId).set(source);
  const kind = classifyUpload("application/pdf", source.originalName);
  const text = await extractText(buffer, kind);
  await ingestSource(source, text);
  const fresh = (await getDb().collection(COLLECTIONS.BRAIN_SOURCES).doc(sourceId).get()).data();
  console.log("INGESTED:", title, "| chars:", fresh?.textLength, "| chunks:", fresh?.chunkCount, "| status:", fresh?.status);
}
process.exit(0);
