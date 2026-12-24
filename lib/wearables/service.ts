import { HttpError } from "@/lib/adams-harness/server-store";
import {
  archiveDevinSession,
  createDevinSession,
  getDevinSession,
  listDevinMessages,
  listDevinSessions,
  resolveDevinConfig,
  sendDevinMessage,
  type DevinConfig,
  type DevinSession,
} from "@/lib/devin/client";
import {
  getHermesRunDetail,
  resolveHermesApproval,
  resolveHermesConfig,
  startHermesRun,
  stopHermesRun,
} from "@/lib/hermes/client";
import { alertLabel, attentionKind, deriveAlerts, type Agent, type AgentSession, type Alert } from "./alerts";
import { paginate, transcriptLines, wrapText, type TranscriptMessage } from "./format";
import { AGENT_ACTIONS, titleFrom, underDailyCap, wrapPrompt, type WearableSettings } from "./policy";
import {
  claimDraft,
  createDraft,
  getDraft,
  logEvent,
  recentDrafts,
  startedToday,
  updateDraft,
  type DraftTurn,
  type WearableDevice,
  type WearableDraft,
} from "./store";

const HERMES_TERMINAL = new Set(["completed", "failed", "cancelled", "interrupted"]);
const HERMES_INSTRUCTIONS =
  "You are answering on a small head-worn display. Reply in plain text, no markdown, and lead with the result.";

export type FeedSession = {
  agent: Agent;
  id: string;
  title: string;
  status: string;
  attention: string | null;
  updatedAt: number;
};

export type Feed = {
  alerts: (Alert & { label: string })[];
  sessions: FeedSession[];
  devin: "ok" | "not_configured" | "unavailable";
  hermes: "ok" | "not_configured";
};

async function devinConfig(settings: WearableSettings): Promise<DevinConfig> {
  const config = await resolveDevinConfig(settings.devinOrgId);
  if (!config) throw new HttpError(503, "Devin is not configured");
  return config;
}

function fromDevin(s: DevinSession): AgentSession {
  return {
    agent: "devin",
    id: s.session_id,
    title: s.title?.trim() || "Devin session",
    status: s.status,
    detail: s.status_detail ?? undefined,
    prCount: s.pull_requests?.length ?? 0,
    updatedAt: s.updated_at ?? s.created_at ?? 0,
  };
}

const lastTurn = (draft: WearableDraft): DraftTurn | undefined => draft.turns?.[draft.turns.length - 1];

/** Polls the newest Hermes turn and stores its result once it settles. */
async function refreshHermes(draft: WearableDraft): Promise<WearableDraft> {
  const turn = lastTurn(draft);
  if (!turn?.runId || (turn.status && HERMES_TERMINAL.has(turn.status))) return draft;
  let next: DraftTurn;
  try {
    const run = await getHermesRunDetail(turn.runId);
    next = { ...turn, status: run.status, ...(run.output || run.error ? { output: run.output || run.error } : {}) };
  } catch {
    // The gateway keeps settled runs only briefly; an unreachable run is not a failure.
    return { ...draft, turns: [...draft.turns!.slice(0, -1), { ...turn, status: turn.status ?? "unknown" }] };
  }
  const turns = [...draft.turns!.slice(0, -1), next];
  if (HERMES_TERMINAL.has(next.status!)) await updateDraft(draft.id, { turns });
  return { ...draft, turns };
}

function fromHermes(draft: WearableDraft): AgentSession {
  return {
    agent: "hermes",
    id: draft.id,
    title: draft.title,
    status: lastTurn(draft)?.status ?? "queued",
    prCount: 0,
    updatedAt: Math.floor(draft.updatedAtMs / 1000),
  };
}

const feedCache = new Map<string, { at: number; feed: Feed }>();

export async function loadFeed(device: WearableDevice, settings: WearableSettings): Promise<Feed> {
  const cached = feedCache.get(device.ownerUid);
  if (cached && Date.now() - cached.at < 8_000) return cached.feed;

  const now = Math.floor(Date.now() / 1000);
  const [config, hermesConfig, draftList] = await Promise.all([
    resolveDevinConfig(settings.devinOrgId),
    resolveHermesConfig(),
    recentDrafts(device.ownerUid),
  ]);

  let devin: Feed["devin"] = config ? "ok" : "not_configured";
  let devinSessions: AgentSession[] = [];
  if (config) {
    try {
      const items = await listDevinSessions(config, { updatedAfter: now - 2 * 86_400 });
      devinSessions = items.filter((s) => !s.is_archived).map(fromDevin);
    } catch {
      devin = "unavailable";
    }
  }
  const hermesDrafts = draftList.filter((d) => d.agent === "hermes" && d.status === "confirmed");
  const hermesSessions = (await Promise.all(hermesDrafts.map(refreshHermes))).map(fromHermes);

  const all = [...devinSessions, ...hermesSessions].sort((a, b) => b.updatedAt - a.updatedAt);
  const feed: Feed = {
    alerts: deriveAlerts(all, now).map((a) => ({ ...a, label: alertLabel(a.kind) })),
    sessions: all.slice(0, 20).map((s) => ({
      agent: s.agent,
      id: s.id,
      title: s.title,
      status: s.detail || s.status,
      attention: attentionKind(s),
      updatedAt: s.updatedAt,
    })),
    devin,
    hermes: hermesConfig ? "ok" : "not_configured",
  };
  feedCache.set(device.ownerUid, { at: Date.now(), feed });
  return feed;
}

const invalidateFeed = (device: WearableDevice) => feedCache.delete(device.ownerUid);

async function hermesDraft(device: WearableDevice, id: string): Promise<WearableDraft> {
  const draft = await getDraft(device, id);
  if (draft.agent !== "hermes" || draft.status !== "confirmed") throw new HttpError(404, "Session not found");
  return draft;
}

export type SessionView = {
  agent: Agent;
  id: string;
  title: string;
  status: string;
  attention: string | null;
  actions: string[];
  page: number;
  pages: number;
  lines: string[];
};

export async function loadSession(
  device: WearableDevice,
  settings: WearableSettings,
  agent: Agent,
  id: string,
  view: { cols: number; rows: number; page?: number },
): Promise<SessionView> {
  let session: AgentSession;
  let messages: TranscriptMessage[];
  let actions: string[];
  if (agent === "devin") {
    const config = await devinConfig(settings);
    const [raw, items] = await Promise.all([getDevinSession(config, id), listDevinMessages(config, id)]);
    session = fromDevin(raw);
    messages = items.map((m) => ({ source: m.source === "devin" ? "devin" : "you", text: m.message }));
    for (const pr of raw.pull_requests ?? []) messages.push({ source: "pr", text: pr.pr_url });
    actions = ["reply", ...AGENT_ACTIONS.devin];
  } else {
    const draft = await refreshHermes(await hermesDraft(device, id));
    session = fromHermes(draft);
    messages = (draft.turns ?? []).flatMap((t) => [
      { source: "you", text: t.text },
      { source: "hermes", text: t.output || `(${t.status ?? "queued"})` },
    ]);
    const running = !HERMES_TERMINAL.has(session.status);
    actions = attentionKind(session) === "needs_approval" ? ["approve", "deny", "stop"] : running ? ["stop"] : ["reply"];
  }
  const lines = transcriptLines(messages, view.cols);
  return {
    agent,
    id,
    title: session.title,
    status: session.detail || session.status,
    attention: attentionKind(session),
    actions,
    ...paginate(lines.length ? lines : ["(no messages yet)"], view.rows, view.page),
  };
}

export async function replyToSession(
  device: WearableDevice,
  settings: WearableSettings,
  agent: Agent,
  id: string,
  text: string,
): Promise<void> {
  if (agent === "devin") {
    await sendDevinMessage(await devinConfig(settings), id, text);
  } else {
    const draft = await refreshHermes(await hermesDraft(device, id));
    const turns = draft.turns ?? [];
    if (!HERMES_TERMINAL.has(lastTurn(draft)?.status ?? "")) throw new HttpError(409, "Hermes is still working");
    const { runId } = await startHermesRun({
      prompt: text,
      instructions: HERMES_INSTRUCTIONS,
      idempotencyKey: `wearable-${draft.id}-${turns.length}`,
      sessionId: `wearable-${draft.id}`,
    });
    await updateDraft(draft.id, { turns: [...turns, { text, runId, status: "queued" }] });
  }
  invalidateFeed(device);
  await logEvent(device, "reply", { agent, sessionId: id, chars: text.length });
}

export async function actOnSession(
  device: WearableDevice,
  settings: WearableSettings,
  agent: Agent,
  id: string,
  action: string,
): Promise<void> {
  if (!AGENT_ACTIONS[agent].includes(action)) throw new HttpError(400, `${action} is not available for ${agent}`);
  if (agent === "devin") {
    await archiveDevinSession(await devinConfig(settings), id);
  } else {
    const runId = lastTurn(await hermesDraft(device, id))?.runId;
    if (!runId) throw new HttpError(409, "No active Hermes run");
    if (action === "stop") {
      await stopHermesRun(runId);
    } else {
      const control = (await getHermesRunDetail(runId)).pendingControl;
      if (!control) throw new HttpError(409, "Nothing is waiting for approval");
      await resolveHermesApproval(runId, control, action === "approve" ? "once" : "deny");
    }
  }
  invalidateFeed(device);
  await logEvent(device, `action_${action}`, { agent, sessionId: id });
}

export type DraftView = { id: string; agent: Agent; status: string; sessionId?: string; lines: string[] };

const draftView = (draft: WearableDraft, cols: number): DraftView => ({
  id: draft.id,
  agent: draft.agent,
  status: draft.status,
  ...(draft.status === "confirmed" ? { sessionId: draft.agent === "devin" ? draft.sessionId : draft.id } : {}),
  lines: wrapText(draft.text, cols),
});

export async function stageDraft(
  device: WearableDevice,
  input: { agent: Agent; text: string },
  cols: number,
): Promise<DraftView> {
  const draft = await createDraft(device, { ...input, title: titleFrom(input.text) });
  await logEvent(device, "draft", { agent: input.agent, draftId: draft.id, chars: input.text.length });
  return draftView(draft, cols);
}

/**
 * Starts the session a draft describes. Idempotent: a draft that already
 * started returns its session, and one that failed is never retried.
 */
export async function confirmDraft(
  device: WearableDevice,
  settings: WearableSettings,
  id: string,
  cols: number,
): Promise<DraftView> {
  const before = await claimDraft(device, id);
  if (before.status === "confirmed") return draftView(before, cols);
  if (before.status === "starting") throw new HttpError(409, "Draft is already starting");
  if (before.status === "failed") throw new HttpError(409, "Start was not confirmed. Check the agent before retrying.");

  const fail = async (error: unknown): Promise<never> => {
    await updateDraft(id, { status: "failed" });
    await logEvent(device, "start_failed", { agent: before.agent, draftId: id });
    throw error;
  };
  // The claim above already counts this draft, so the cap is inclusive.
  const used = startedToday(await recentDrafts(device.ownerUid));
  if (!underDailyCap(used - 1, settings.dailySessionCap)) {
    return fail(new HttpError(429, `Daily limit of ${settings.dailySessionCap} sessions reached`));
  }

  let patch: Partial<WearableDraft>;
  try {
    if (before.agent === "devin") {
      const session = await createDevinSession(await devinConfig(settings), {
        prompt: wrapPrompt(before.text, settings.repo),
        maxAcu: settings.maxAcu,
        repo: settings.repo,
        tags: ["adams-wearable", device.kind],
        title: before.title,
      });
      patch = { sessionId: session.session_id };
    } else {
      const { runId } = await startHermesRun({
        prompt: wrapPrompt(before.text, settings.repo),
        instructions: HERMES_INSTRUCTIONS,
        idempotencyKey: `wearable-${id}-0`,
        sessionId: `wearable-${id}`,
      });
      patch = { turns: [{ text: before.text, runId, status: "queued" }] };
    }
  } catch (error) {
    return fail(error);
  }
  await updateDraft(id, { ...patch, status: "confirmed" });
  invalidateFeed(device);
  await logEvent(device, "start", { agent: before.agent, draftId: id });
  return draftView({ ...before, ...patch, status: "confirmed" }, cols);
}
