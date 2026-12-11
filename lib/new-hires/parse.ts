/**
 * 2026 NEW HIRES workbook → ParsedHire[].
 *
 * Three source-of-truth tracker tabs (MC AEC / All Other / CPR) share the same
 * column family but not the same layout — MC/CPR carry craft columns
 * (Arcoro Complete, OSHA Card, 10-Panel Drug Screen, GC Orientation) that
 * All Other lacks, and post-hire owner prefixes differ ((Tangie) vs (Holly)).
 * Everything is keyed off header names, never positions.
 *
 * Done semantics (HOW TO tab):
 *   "Y" / "REHIRE"  → done
 *   "REQUESTED" / any other text / blank → not done
 *   Info fields (sizes, translator, IT/vehicle needs, onboarding location,
 *   OSHA card copy) are captured verbatim but never gate the stage.
 */
import { createHash } from "node:crypto";
import { parseXlsx, excelDate, type Workbook } from "@/lib/xlsx";

const TRACKER_TABS = ["MC AEC New Hires", "All Other AEC New Hires", "CPR New Hires"] as const;

export type OnboardingStage = "pre-hire" | "onboarding" | "post-hire" | "complete";

interface StepDef {
  key: string;
  phase: "preHire" | "onboarding" | "postHire";
  /** false = informational only; never gates the stage */
  gate: boolean;
}

/** Normalized header name (owner prefix stripped, lowercased, alnum) → step */
const STEP_BY_HEADER: Record<string, StepDef> = {
  offerdisclosuresent: { key: "offerDisclosure", phase: "preHire", gate: true },
  paperworksentinarcoro: { key: "arcoroSent", phase: "preHire", gate: true },
  eecoderecorded: { key: "eeCodeRecorded", phase: "preHire", gate: true },
  arcoropaperworkcomplete: { key: "arcoroComplete", phase: "preHire", gate: true },
  onboardingemailtonewhire: { key: "onboardingEmail", phase: "preHire", gate: true },
  backgroundresults: { key: "backgroundResults", phase: "preHire", gate: true },
  copyofoshacardreceivedinfoonly: { key: "oshaCard", phase: "preHire", gate: false },
  "10paneldrugscreen": { key: "drugScreen", phase: "preHire", gate: true },
  gcorientation: { key: "gcOrientation", phase: "preHire", gate: true },
  itneeds: { key: "itNeeds", phase: "preHire", gate: false },
  vehicleneeds: { key: "vehicleNeeds", phase: "preHire", gate: false },
  passedmvr: { key: "passedMvr", phase: "preHire", gate: true },
  tshirtsize: { key: "tshirtSize", phase: "preHire", gate: false },
  glovesize: { key: "gloveSize", phase: "preHire", gate: false },
  "conversion?": { key: "conversion", phase: "preHire", gate: false },
  "translatorneeded?": { key: "translator", phase: "preHire", gate: false },
  onboardinglocation: { key: "onboardingLocation", phase: "preHire", gate: false },
  internalnewhireemail: { key: "internalNewHireEmail", phase: "preHire", gate: true },

  drugscreenresults: { key: "drugScreenResults", phase: "onboarding", gate: true },
  completenewhireinonboarding: { key: "completeInOnboarding", phase: "onboarding", gate: true },
  everify: { key: "eVerify", phase: "onboarding", gate: true },
  docsscannedtofile: { key: "docsScanned", phase: "onboarding", gate: true },

  pushtocorehr: { key: "pushToCorehr", phase: "postHire", gate: true },
  spectrum: { key: "spectrum", phase: "postHire", gate: true },
  en: { key: "en", phase: "postHire", gate: true },
  emailtoshelly: { key: "emailToShelly", phase: "postHire", gate: true },
};

const FIELD_HEADERS: Record<string, string> = {
  count: "count",
  lastname: "lastName",
  firstname: "firstName",
  "on-boardingdate": "onboardingDate",
  onboardingdate: "onboardingDate",
  hiredate: "hireDate",
  "60-daysdate": "days60",
  "90-daysdate": "days90",
  "6-monthsdate": "months6",
  eecode: "eeCode",
  position: "position",
  location: "location",
  supervisor: "supervisor",
  jobsite: "jobsite",
  source: "source",
  fee: "fee",
  phonenumber: "phone",
  phone: "phone",
  email: "email",
};

/** "(Tangie) Internal New Hire Email" → "internalnewhireemail" */
const normHeader = (h: string) =>
  h.replace(/^\([^)]*\)\s*/, "").toLowerCase().replace(/[^a-z0-9?]+/g, "");

/** Explicit not-done markers; any other non-blank value (Y, REHIRE, N/A,
 *  Complete, Sent, confirmation #s) records that the step happened. */
const NOT_DONE = new Set([
  "", "n", "no", "requested", "ordered", "unsent", "onboarding sent",
  "pending", "tbd", "waiting",
]);
const isDoneValue = (v: string) => !NOT_DONE.has(v.trim().toLowerCase());

export interface ChecklistStep {
  value: string;
  done: boolean;
  gate: boolean;
  phase: "preHire" | "onboarding" | "postHire";
}

export interface ParsedHire {
  sheet: string;
  rowIndex: number; // 1-based row number in the sheet
  lastName: string;
  firstName: string;
  onboardingDate: string;
  hireDate: string;
  days60: string;
  days90: string;
  months6: string;
  eeCode: string;
  position: string;
  location: string;
  supervisor: string;
  jobsite: string;
  source: string;
  fee: string;
  phone: string;
  email: string;
  checklist: Record<string, ChecklistStep>;
  stage: OnboardingStage;
  missing: { preHire: number; onboarding: number; postHire: number };
  /** Stable identity for matching: eeCode when present, else surrogate */
  syncKey: string;
  rowHash: string;
}

export async function parseWorkbook(bytes: ArrayBuffer | Buffer | Uint8Array): Promise<ParsedHire[]> {
  const wb: Workbook = await parseXlsx(bytes);
  const hires: ParsedHire[] = [];

  for (const tab of TRACKER_TABS) {
    const rows = wb.sheets.get(tab);
    if (!rows || rows.length < 2) continue;

    // Find the header row — the one containing "Last Name"
    let headerIdx = -1;
    for (let i = 0; i < Math.min(rows.length, 6); i++) {
      if (rows[i]?.some((c) => normHeader(c) === "lastname")) {
        headerIdx = i;
        break;
      }
    }
    if (headerIdx < 0) continue;

    // header name → column index
    const fieldCol = new Map<string, number>();
    const stepCol = new Map<number, StepDef>();
    rows[headerIdx].forEach((h, col) => {
      const n = normHeader(h ?? "");
      if (!n) return;
      if (FIELD_HEADERS[n]) fieldCol.set(FIELD_HEADERS[n], col);
      else if (STEP_BY_HEADER[n]) stepCol.set(col, STEP_BY_HEADER[n]);
    });

    for (let i = headerIdx + 1; i < rows.length; i++) {
      const r = rows[i];
      if (!r) continue;
      const get = (f: string) => (fieldCol.has(f) ? (r[fieldCol.get(f)!] ?? "").trim() : "");
      const lastName = get("lastName");
      const firstName = get("firstName");
      if (!lastName && !firstName) continue; // blank/footer rows

      const checklist: Record<string, ChecklistStep> = {};
      for (const [col, def] of stepCol) {
        const value = (r[col] ?? "").trim();
        checklist[def.key] = {
          value,
          done: def.gate ? isDoneValue(value) : value.length > 0,
          gate: def.gate,
          phase: def.phase,
        };
      }

      const missing = { preHire: 0, onboarding: 0, postHire: 0 };
      for (const s of Object.values(checklist)) if (s.gate && !s.done) missing[s.phase]++;

      // Stage = the phase following the last fully-complete phase. A blank
      // gate cell in an earlier phase while a later phase is all-done is a
      // tracking gap (surfaced via `missing`), not the pipeline position.
      const phaseComplete = (p: "preHire" | "onboarding" | "postHire") =>
        !Object.values(checklist).some((s) => s.gate && s.phase === p && !s.done);
      const stage: OnboardingStage = phaseComplete("postHire")
        ? "complete"
        : phaseComplete("onboarding")
          ? "post-hire"
          : phaseComplete("preHire")
            ? "onboarding"
            : "pre-hire";

      const eeCode = get("eeCode");
      const hireDate = excelDate(get("hireDate"));
      const rowForHash = JSON.stringify([tab, i, ...r]);
      const syncKey = eeCode
        ? `ee_${eeCode}`
        : `ln_${lastName.toLowerCase()}_${firstName.toLowerCase()}_${hireDate}`;

      hires.push({
        sheet: tab,
        rowIndex: i + 1,
        lastName, firstName,
        onboardingDate: excelDate(get("onboardingDate")),
        hireDate,
        days60: excelDate(get("days60")),
        days90: excelDate(get("days90")),
        months6: excelDate(get("months6")),
        eeCode,
        position: get("position"),
        location: get("location"),
        supervisor: get("supervisor"),
        jobsite: get("jobsite"),
        source: get("source"),
        fee: get("fee"),
        phone: get("phone"),
        email: get("email").toLowerCase(),
        checklist, stage, missing, syncKey,
        rowHash: createHash("sha256").update(rowForHash).digest("hex").slice(0, 16),
      });
    }
  }
  return hires;
}
