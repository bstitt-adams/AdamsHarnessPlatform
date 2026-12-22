import { readFileSync } from "node:fs";
for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const { answerBrainQuestion, queryAnyActiveBrain } = await import("../lib/adams-brain/retrieval");
const q = process.argv[2] || "What PPE is required on a jobsite?";
const ans = await queryAnyActiveBrain(q);
console.log("ANSWER:", (ans?.answer || "null").slice(0, 800));
console.log("citations:", ans?.citations?.length, "insufficient:", ans?.insufficientEvidence);
process.exit(0);
