/**
 * Firestore → PostgreSQL document-store migration.
 *
 * Walks every root collection + subcollection via listCollections(), encodes
 * each doc the same way lib/db/serialize.ts does (Timestamp → {"__ts": ms}),
 * and UPSERTs into `documents(collection, id, data jsonb)`.
 *
 * Usage:
 *   node scripts/migrate-firestore-to-pg.mjs --dry-run        # counts only
 *   node scripts/migrate-firestore-to-pg.mjs                  # migrate
 *   node scripts/migrate-firestore-to-pg.mjs --verify         # reconcile counts
 *
 * Requires: FIREBASE_* env (from .env.local) + DATABASE_URL.
 * Idempotent: re-running upserts every doc (safe dual-run resync).
 */
import { readFileSync } from "node:fs";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z_0-9]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}

const DRY = process.argv.includes("--dry-run");
const VERIFY = process.argv.includes("--verify");
const BATCH = 400;

const { initializeApp, cert } = await import("firebase-admin/app");
const { getFirestore, Timestamp, GeoPoint, DocumentReference } = await import("firebase-admin/firestore");
const { default: pg } = await import("pg");

const app = initializeApp({
  credential: cert({
    projectId: process.env.FIREBASE_PROJECT_ID,
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    privateKey: (process.env.FIREBASE_PRIVATE_KEY || "").replace(/\\n/g, "\n"),
  }),
});
const db = getFirestore(app);
db.settings({ ignoreUndefinedProperties: true });

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

/** Mirror of lib/db/serialize.ts encodeValue for admin-SDK value shapes. */
function encodeValue(v) {
  if (v === null || v === undefined) return v;
  if (v instanceof Timestamp) return { __ts: v.toMillis() };
  if (v instanceof GeoPoint) return { __geo: { lat: v.latitude, lng: v.longitude } };
  if (v instanceof DocumentReference) return { __ref: v.path };
  if (v && typeof v === "object") {
    // Admin Timestamp quacks like {seconds, nanoseconds} too
    if (typeof v.seconds === "number" && typeof v.nanoseconds === "number" && typeof v.toMillis === "function") {
      return { __ts: v.toMillis() };
    }
    if (Array.isArray(v)) return v.map(encodeValue);
    const out = {};
    for (const [k, val] of Object.entries(v)) out[k] = encodeValue(val);
    return out;
  }
  return v;
}

async function* walkCollection(colRef, colPath) {
  let last = null;
  for (;;) {
    let q = colRef.orderBy("__name__").limit(BATCH);
    if (last) q = q.startAfter(last);
    const snap = await q.get();
    if (snap.empty) break;
    for (const d of snap.docs) {
      yield { collection: colPath, id: d.id, data: d.data(), ref: d.ref };
      last = d.ref;
    }
    if (snap.size < BATCH) break;
  }
}

async function migrateCollection(colRef, colPath, stats) {
  for await (const doc of walkCollection(colRef, colPath)) {
    stats[colPath] = (stats[colPath] ?? 0) + 1;
    if (!DRY) {
      await pool.query(
        `INSERT INTO documents (collection, id, data, updated_at)
         VALUES ($1, $2, $3::jsonb, now())
         ON CONFLICT (collection, id)
         DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
        [doc.collection, doc.id, JSON.stringify(encodeValue(doc.data))],
      );
    }
    for (const sub of await doc.ref.listCollections()) {
      await migrateCollection(sub, `${colPath}/${doc.id}/${sub.id}`, stats);
    }
  }
}

const roots = await db.listCollections();
const stats = {};
const t0 = Date.now();

for (const col of roots) {
  if (VERIFY) {
    const cnt = await pool.query("SELECT COUNT(*)::int AS c FROM documents WHERE collection = $1", [col.id]);
    console.log(`${col.id}: pg=${cnt.rows[0].c}`);
    continue;
  }
  try {
    await migrateCollection(col, col.id, stats);
    console.log(`${col.id}: ${stats[col.id] ?? 0} docs`);
  } catch (e) {
    console.error(`FAILED ${col.id}: ${e.message}`);
  }
}

if (VERIFY) {
  const { rows } = await pool.query("SELECT COUNT(*)::int AS c FROM documents");
  console.log(`TOTAL pg docs: ${rows[0].c}`);
} else {
  const total = Object.values(stats).reduce((a, b) => a + b, 0);
  console.log(`\n${DRY ? "DRY-RUN" : "MIGRATED"}: ${total} docs across ${Object.keys(stats).length} collections in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

await pool.end();
