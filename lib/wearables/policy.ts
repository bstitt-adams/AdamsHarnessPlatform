import { z } from "zod";

export type WearableSettings = {
  /** Kill switch. Off until an admin turns it on. */
  enabled: boolean;
  /** max_acu_limit for each Devin session started from glasses. */
  maxAcu: number;
  /** Sessions and runs that may be started from glasses per UTC day. */
  dailySessionCap: number;
  /** owner/repo the dictated prompts are scoped to. */
  repo: string;
  devinOrgId: string;
};

export const DEFAULT_SETTINGS: WearableSettings = {
  enabled: false,
  maxAcu: 5,
  dailySessionCap: 10,
  repo: "bstitt-adams/AdamsHarnessPlatform",
  devinOrgId: "",
};

export const settingsSchema = z.strictObject({
  enabled: z.boolean(),
  maxAcu: z.number().int().min(1).max(50),
  dailySessionCap: z.number().int().min(0).max(100),
  repo: z.string().trim().regex(/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/),
  devinOrgId: z.string().trim().max(100).regex(/^(org-[A-Za-z0-9_-]+)?$/),
});

export function resolveSettings(stored: unknown): WearableSettings {
  const merged = { ...DEFAULT_SETTINGS, ...(stored && typeof stored === "object" ? stored : {}) };
  const parsed = settingsSchema.safeParse(merged);
  // A corrupt settings document must fail closed, not open.
  return parsed.success ? parsed.data : { ...DEFAULT_SETTINGS, enabled: false };
}

const dictated = z.string().trim().min(3).max(2000);
export const agentSchema = z.enum(["devin", "hermes"]);
export const sessionIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,200}$/);

export const pairSchema = z.strictObject({
  code: z.string().min(1).max(40),
  kind: z.enum(["blade", "g2"]),
  name: z.string().trim().min(1).max(60).default("Glasses"),
});
export const draftSchema = z.strictObject({ agent: agentSchema, text: dictated });
export const replySchema = z.strictObject({ text: dictated });
export const noteSchema = z.strictObject({ text: dictated });
export const actionSchema = z.strictObject({ action: z.enum(["approve", "deny", "stop", "sleep"]) });

/** Actions each agent supports; anything else is a 400. */
export const AGENT_ACTIONS: Record<"devin" | "hermes", readonly string[]> = {
  devin: ["sleep"],
  hermes: ["approve", "deny", "stop"],
};

/**
 * Fixed guard rails placed around every dictated prompt. A prompt is not an
 * access boundary: repo permissions and branch protection are the real limits.
 */
export function wrapPrompt(text: string, repo: string): string {
  return [
    `Repository: ${repo}.`,
    "This request was dictated on smart glasses and may contain transcription errors.",
    "If the request is ambiguous, ask before changing anything.",
    "",
    "Request:",
    text.trim(),
    "",
    "Rules: if this needs code changes, work on a new branch and open a pull request against main with a summary of the tests you ran.",
    "Do not merge, deploy, send email or messages, or modify production data or secrets.",
  ].join("\n");
}

export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function underDailyCap(startedToday: number, cap: number): boolean {
  return startedToday < cap;
}

/** Card title for a note or draft: first line, trimmed to fit a task title. */
export function titleFrom(text: string, max = 80): string {
  const first = text.trim().split("\n")[0].replace(/\s+/g, " ");
  return first.length <= max ? first : first.slice(0, max - 1).trimEnd() + "…";
}
