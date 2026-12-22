import { readFileSync } from "node:fs";
for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const { answerBrainQuestion } = await import("../lib/adams-brain/retrieval");
try {
  const ans = await answerBrainQuestion("company-handbooks", "people", process.argv[2] || "What PPE is required on a jobsite?");
  console.log("ANSWER:", (ans?.answer || "null").slice(0, 700));
  console.log("citations:", ans?.citations?.length, "insufficient:", ans?.insufficientEvidence, "model:", ans?.model);
} catch (e) {
  console.log("THREW:", e instanceof Error ? e.message.slice(0, 400) : e);
}
process.exit(0);
