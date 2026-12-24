// In-memory stand-in for the platform's /api/wearables/v1 contract, so the
// Blade and G2 clients can be exercised without Devin, Hermes or speech costs.
// Same routes, status codes and response shapes as app/api/wearables/v1.

export const DEMO_PAIR_CODE = "DEM0000000";
export const DEMO_TOKEN = "awd_" + "demo".repeat(10) + "tok";
const BASE = "/api/wearables/v1";
const DICTATION = "Add a recent reports filter to the documents page";

function wrap(text, cols) {
  const out = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (let word of paragraph.split(/ +/).filter(Boolean)) {
      while (word.length > cols) {
        if (line) out.push(line), (line = "");
        out.push(word.slice(0, cols));
        word = word.slice(cols);
      }
      if (!line) line = word;
      else if (line.length + 1 + word.length <= cols) line += " " + word;
      else out.push(line), (line = word);
    }
    out.push(line);
  }
  return out;
}

const clamp = (value, min, max, fallback) => {
  const n = Number.parseInt(value ?? "", 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

const LABEL = { needs_input: "NEEDS INPUT", needs_approval: "NEEDS APPROVAL", pull_request: "PULL REQUEST", completed: "COMPLETED", failed: "FAILED" };

export function makeWearablesFixture() {
  let next = 1;
  const drafts = new Map();
  const notes = [];
  const sessions = [
    { agent: "devin", id: "devin-demo1", title: "Recent reports filter", status: "waiting_for_user", attention: "needs_input",
      messages: [["you", "Add a Recent reports shortcut in /portal/documents."], ["devin", "Should recent mean the past 7 days or the past 30 days?"]] },
    { agent: "devin", id: "devin-demo2", title: "Fix date boundary test", status: "finished", attention: "pull_request",
      messages: [["you", "Fix the failing date boundary test."], ["devin", "Fixed and opened a pull request. Checks are pending."], ["pr", "https://github.com/bstitt-adams/AdamsHarnessPlatform/pull/42"]] },
    { agent: "hermes", id: "hermes-demo1", title: "Clean up stale branches", status: "waiting_for_approval", attention: "needs_approval",
      messages: [["you", "Clean up merged branches in the workspace."], ["hermes", "(waiting_for_approval)"]] },
  ];
  const find = (agent, id) => sessions.find((s) => s.agent === agent && s.id === id);
  const actions = (s) =>
    s.agent === "devin" ? ["reply", "sleep"] : s.attention === "needs_approval" ? ["approve", "deny", "stop"] : s.status === "running" ? ["stop"] : ["reply"];

  /** Returns [status, body] or null when the path is not a wearables route. */
  function route(method, url, headers, body) {
    const [path, query = ""] = url.split("?");
    if (!path.startsWith(BASE + "/")) return null;
    const rest = path.slice(BASE.length + 1).split("/");
    const q = new URLSearchParams(query);
    const cols = clamp(q.get("cols"), 16, 60, 30);
    const rows = clamp(q.get("rows"), 3, 12, 9);
    const json = () => {
      try { return JSON.parse(body.toString("utf8")); } catch { return null; }
    };
    const text = () => {
      const t = json()?.text;
      return typeof t === "string" && t.trim().length >= 3 && t.length <= 2000 ? t.trim() : null;
    };

    if (method === "POST" && rest.join("/") === "pair") {
      const code = String(json()?.code ?? "").toUpperCase().replace(/^ADAMS-PAIR:/, "").replace(/[\s-]/g, "");
      return code === DEMO_PAIR_CODE
        ? [200, { token: DEMO_TOKEN, name: "Glasses", expiresAtMs: Date.now() + 30 * 86_400_000 }]
        : [401, { error: "Invalid or expired pairing code" }];
    }
    if (headers.authorization !== `Bearer ${DEMO_TOKEN}`) return [401, { error: "Device not paired" }];

    if (method === "GET" && rest.join("/") === "feed") {
      return [200, {
        alerts: sessions.filter((s) => s.attention).map((s) => ({
          id: `${s.agent}:${s.id}:${s.attention}`, agent: s.agent, sessionId: s.id, kind: s.attention, title: s.title, label: LABEL[s.attention],
        })),
        sessions: sessions.map(({ messages, ...s }, i) => ({ ...s, updatedAt: 1_800_000_000 - i })),
        devin: "ok",
        hermes: "ok",
      }];
    }
    if (rest[0] === "sessions" && rest.length >= 3) {
      const s = find(rest[1], rest[2]);
      if (!s) return [404, { error: "Session not found" }];
      if (method === "GET" && rest.length === 3) {
        const lines = [];
        for (const [who, msg] of s.messages) {
          if (lines.length) lines.push("");
          lines.push(...wrap(`${who.toUpperCase()}: ${msg}`, cols));
        }
        const pages = Math.max(1, Math.ceil(lines.length / rows));
        const page = q.has("page") ? clamp(q.get("page"), 1, pages, 1) : pages;
        return [200, { agent: s.agent, id: s.id, title: s.title, status: s.status, attention: s.attention, actions: actions(s),
          page, pages, lines: lines.slice((page - 1) * rows, page * rows) }];
      }
      if (method === "POST" && rest[3] === "reply") {
        const reply = text();
        if (!reply) return [400, { error: "Invalid request" }];
        s.messages.push(["you", reply], [s.agent, "Thanks, continuing."]);
        s.status = s.agent === "devin" ? "working" : "running";
        s.attention = null;
        return [200, { ok: true }];
      }
      if (method === "POST" && rest[3] === "action") {
        const action = json()?.action;
        if (!actions(s).includes(action) || action === "reply") return [400, { error: `${action} is not available for ${s.agent}` }];
        if (action === "sleep") sessions.splice(sessions.indexOf(s), 1);
        else {
          s.status = action === "approve" ? "completed" : "cancelled";
          s.attention = action === "approve" ? "completed" : null;
          s.messages[s.messages.length - 1] = ["hermes", action === "approve" ? "Removed 3 merged branches." : `(${s.status})`];
        }
        return [200, { ok: true }];
      }
    }
    if (method === "POST" && rest.join("/") === "drafts") {
      const prompt = text();
      const agent = json()?.agent;
      if (!prompt || !["devin", "hermes"].includes(agent)) return [400, { error: "Invalid request" }];
      const draft = { id: `draft${next++}`, agent, text: prompt, status: "pending" };
      drafts.set(draft.id, draft);
      return [200, { id: draft.id, agent, status: "pending", lines: wrap(prompt, cols) }];
    }
    if (method === "POST" && rest[0] === "drafts" && rest[2] === "confirm") {
      const draft = drafts.get(rest[1]);
      if (!draft) return [404, { error: "Draft not found" }];
      if (draft.status === "pending") {
        draft.status = "confirmed";
        draft.sessionId = `${draft.agent}-new${next++}`;
        sessions.unshift({ agent: draft.agent, id: draft.sessionId, title: draft.text.slice(0, 40), status: draft.agent === "devin" ? "working" : "running",
          attention: null, messages: [["you", draft.text], [draft.agent, "Started."]] });
      }
      return [200, { id: draft.id, agent: draft.agent, status: "confirmed", sessionId: draft.sessionId, lines: wrap(draft.text, cols) }];
    }
    if (method === "POST" && rest.join("/") === "transcribe") {
      if (body.length < 44 || body.toString("latin1", 0, 4) !== "RIFF" || body.toString("latin1", 8, 12) !== "WAVE") {
        return [400, { error: "Expected a WAV recording" }];
      }
      return [200, { text: DICTATION }];
    }
    if (method === "POST" && rest.join("/") === "notes") {
      const note = text();
      if (!note) return [400, { error: "Invalid request" }];
      notes.push(note);
      return [200, { id: `note${notes.length}`, title: note.slice(0, 80) }];
    }
    return [404, { error: "Not found" }];
  }
  return { route, notes };
}
