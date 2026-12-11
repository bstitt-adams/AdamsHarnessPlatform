/**
 * One-off: set lms_courses.thumbnailUrl from free Unsplash CDN images, chosen
 * by title keywords. Idempotent — skips courses that already have a thumbnail.
 * All URLs verified HTTP 200 on 2026-12-11. Run: node scripts/_seed-course-thumbnails.mjs
 */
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

const U = (id) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=800&q=80`;
const IMG = {
  constructionSite: U("1541888946425-d81bb19240f5"),
  constructionCranes: U("1504307651254-35680f356dfd"),
  blueprint: U("1503387762-592deb58ef4e"),
  planningDesk: U("1454165804606-c3d57bc86b40"),
  engineerLaptop: U("1581094794329-c8112a89af12"),
  labSafety: U("1581092918056-0c4c3acd3789"),
  warehouse: U("1578575437130-527eed3abbec"),
  forklift: U("1586528116311-ad8dd3c8310d"),
  excavator: U("1601524909162-ae8725290836"),
  excavator2: U("1565008447742-97f6f38c985c"),
  teamMeeting: U("1517048676732-d65bc937f952"),
  teamPlanning: U("1552664730-d307ca884978"),
  buildingStructure: U("1487958449943-2429e8be8625"),
  blueprints2: U("1431576901776-e539bd916ba2"),
  financeDocs: U("1554224155-8d04cb21cd6c"),
  laptopLearning: U("1516321318423-f06f85e504b3"),
  classroom: U("1524178232363-1fb2b075b655"),
  audience: U("1523580494863-6f3031224c94"),
  whiteboard: U("1517486808906-6ca8b3f04846"),
  electrician: U("1621905252507-b35492cc74b4"),
  electrician2: U("1621905251189-08b45d6a269e"),
  electricalPanel: U("1558618666-fcd25c85cd64"),
  womanEngineer: U("1581091226825-a6a2a5aee158"),
  hardhat: U("1567789884554-0b844b597180"),
  hardhat2: U("1590496793929-36417d3117de"),
  tools: U("1504917595217-d4dc5ebe6122"),
  tools2: U("1530124566582-a618bc2615dc"),
  powerTools: U("1572981779307-38b8cabb2407"),
  ladder: U("1586864387967-d02ef85d93e8"),
  scaffold: U("1620067925093-801122ac1408"),
  craneHook: U("1574359411659-15573a27fd0c"),
  fireSafety: U("1587293852726-70cdb56c2866"),
  helmet: U("1592805144716-feeccccef5ac"),
  powerLines: U("1473341304170-971dccb5ac1e"),
  warningSign: U("1508514177221-188b1cf16e9d"),
};

// Ordered — first matching rule wins.
const RULES = [
  [/forklift|telehandler|rtfl/, [IMG.forklift, IMG.warehouse]],
  [/earth.?moving|excavat|trench/, [IMG.excavator, IMG.excavator2]],
  [/mewp|scissor|aerial|boom lift/, [IMG.craneHook, IMG.constructionCranes]],
  [/ladder|stairway|stairs/, [IMG.ladder, IMG.buildingStructure]],
  [/scaffold/, [IMG.scaffold, IMG.buildingStructure, IMG.constructionCranes]],
  [/fall|falls/, [IMG.scaffold, IMG.ladder, IMG.constructionCranes]],
  [/arc flash|nfpa|electr|qualified electrician/, [IMG.electrician, IMG.electrician2, IMG.electricalPanel, IMG.powerLines]],
  [/lockout|tagout/, [IMG.electricalPanel, IMG.tools2]],
  [/confined space/, [IMG.constructionSite, IMG.hardhat2]],
  [/struck|caught|stcky/, [IMG.excavator2, IMG.constructionSite]],
  [/crane|derrick/, [IMG.craneHook, IMG.constructionCranes]],
  [/silica|dust|health haz|respirable|blood.?bourn|bloodborne|hazard communication|hazcom|ergonomic/, [IMG.labSafety, IMG.hardhat2]],
  [/fire|extinguisher|flammable|prevention/, [IMG.fireSafety]],
  [/sign|signal|barricade/, [IMG.warningSign]],
  [/tool|fastening|powder actuated|hilti|dewalt/, [IMG.tools, IMG.powerTools, IMG.tools2]],
  [/concrete|masonry/, [IMG.buildingStructure, IMG.constructionSite]],
  [/material.?hand/, [IMG.warehouse, IMG.forklift]],
  [/ppe|personal protective/, [IMG.helmet, IMG.hardhat, IMG.hardhat2]],
  [/motor vehicle|vehicle|driving/, [IMG.warehouse, IMG.excavator]],
  [/orientation|new hire|onboarding/, [IMG.teamMeeting, IMG.classroom, IMG.teamPlanning]],
  [/recordkeep|managing|program|kickoff|pre.?task/, [IMG.planningDesk, IMG.blueprint, IMG.financeDocs]],
  [/osha|safety|hazard|week|nutshell|ansi/, [IMG.warningSign, IMG.hardhat, IMG.hardhat2, IMG.helmet]],
  [/visual|lesson|fsl|e0800|is0|module/, [IMG.laptopLearning, IMG.classroom, IMG.whiteboard]],
];
const GENERIC = [IMG.constructionSite, IMG.hardhat, IMG.engineerLaptop, IMG.blueprint, IMG.womanEngineer, IMG.teamPlanning];

const hash = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };

const snap = await db.collection("lms_courses").get();
let set = 0, skipped = 0;
for (const doc of snap.docs) {
  const c = doc.data();
  if (c.thumbnailUrl) { skipped++; continue; }
  const hay = `${c.title || ""} ${c.slug || ""}`.toLowerCase();
  const rule = RULES.find(([re]) => re.test(hay));
  const pool = rule ? rule[1].filter(Boolean) : GENERIC;
  const url = pool[hash(doc.id) % pool.length];
  await doc.ref.update({ thumbnailUrl: url, updatedAt: FieldValue.serverTimestamp() });
  set++;
  console.log(`${rule ? "match" : "gen  "}  ${(c.title || doc.id).slice(0, 55).padEnd(56)} → ${url.split("photo-")[1].split("?")[0]}`);
}
console.log(`\nset=${set} skipped=${skipped}`);
