/** Alert derivation for the wearables feed. Stateless: clients dedupe on `id`. */

export type Agent = "devin" | "hermes";

export type AgentSession = {
  agent: Agent;
  id: string;
  title: string;
  /** Raw upstream status, e.g. Devin "running" or Hermes "completed". */
  status: string;
  /** Devin status_detail, when present. */
  detail?: string;
  prCount: number;
  /** Unix seconds. */
  updatedAt: number;
};

export type AlertKind = "needs_input" | "needs_approval" | "pull_request" | "completed" | "failed";

export type Alert = {
  id: string;
  agent: Agent;
  sessionId: string;
  kind: AlertKind;
  title: string;
};

const LABEL: Record<AlertKind, string> = {
  needs_input: "NEEDS INPUT",
  needs_approval: "NEEDS APPROVAL",
  pull_request: "PULL REQUEST",
  completed: "COMPLETED",
  failed: "FAILED",
};

/** The one thing about a session that most needs the wearer, or null. */
export function attentionKind(s: AgentSession): AlertKind | null {
  if (s.agent === "devin") {
    if (s.detail === "waiting_for_user") return "needs_input";
    if (s.detail === "waiting_for_approval") return "needs_approval";
    if (s.status === "error" || s.detail === "error") return "failed";
    if (s.prCount > 0) return "pull_request";
    return null;
  }
  if (s.status === "awaiting_approval" || s.status === "waiting_for_approval") return "needs_approval";
  if (s.status === "failed" || s.status === "interrupted") return "failed";
  if (s.status === "completed") return "completed";
  return null;
}

export function alertLabel(kind: AlertKind): string {
  return LABEL[kind];
}

/** Alerts for sessions updated within `windowSeconds` of `now`, newest first. */
export function deriveAlerts(sessions: AgentSession[], now: number, windowSeconds = 86_400): Alert[] {
  return sessions
    .filter((s) => now - s.updatedAt <= windowSeconds)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .flatMap((s) => {
      const kind = attentionKind(s);
      if (!kind) return [];
      // prCount is part of the id so a second pull request alerts again.
      const id = `${s.agent}:${s.id}:${kind}${kind === "pull_request" ? `:${s.prCount}` : ""}`;
      return [{ id, agent: s.agent, sessionId: s.id, kind, title: s.title }];
    });
}
