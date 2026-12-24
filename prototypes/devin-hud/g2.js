import {
  waitForEvenAppBridge,
  AudioInputSource,
  TextContainerProperty,
  TextContainerUpgrade,
  CreateStartUpPageContainer,
  OsEventTypeList,
} from "@evenrealities/even_hub_sdk";

// Agent console for the Even G2: the same screens as the Blade app, on the
// same /api/wearables/v1 contract. Swipe = move or page, tap = select,
// double tap = back.

const PLATFORM = "https://adams-platform.delightfulground-f63f4c08.eastus2.azurecontainerapps.io";
// Served by the bench bridge: talk to its fixture instead of the platform.
const fixture = ["127.0.0.1", "localhost"].includes(location.hostname) && location.port === "4186";
const API = (fixture ? "" : PLATFORM) + "/api/wearables/v1";
const COLS = 48;
const ROWS = 6;
const QUERY = `?cols=${COLS}&rows=${ROWS}`;
const NEW = ["devin", "hermes", "note"];
const RATE = 16000;

const screen = document.querySelector("#card");
const target = { containerID: 1, containerName: "adams" };
let hud;
let shown = "";
let token = "";
let state = "list";
let busy = false;
let sessions = [];
let alerts = 0;
let selected = 0;
let actionSelected = 0;
let actions = [];
let agent, id, view, pending, draftId;
let recording = null;
let refreshTimer;

const fit = (s, max) => (s.length <= max ? s : s.slice(0, max - 2) + "..");

async function draw(text) {
  screen.textContent = text;
  if (!hud || shown === text) return;
  shown = text;
  await hud.textContainerUpgrade(new TextContainerUpgrade({ ...target, content: text }));
}

// ----- storage and API ------------------------------------------------------

async function loadToken() {
  token = (await hud?.getLocalStorage("token").catch(() => "")) || localStorage.getItem("token") || "";
}

async function saveToken(value) {
  token = value;
  localStorage.setItem("token", value);
  await hud?.setLocalStorage("token", value).catch(() => false);
}

/** Returns { status, body }; status 0 means the request never completed. */
async function api(method, path, body) {
  try {
    const binary = body instanceof Uint8Array;
    const response = await fetch(API + path, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : { "Content-Type": binary ? "audio/wav" : "application/json" }),
      },
      body: body === undefined ? undefined : binary ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(binary || method === "POST" ? 45000 : 15000),
    });
    return { status: response.status, body: await response.json().catch(() => ({})) };
  } catch {
    return { status: 0, body: {} };
  }
}

function errorText(r) {
  if (r.status === 0) return "OFFLINE\n\nNo connection to Adams Platform";
  if (r.status === 401) return "NOT PAIRED\n\nEnter the pairing code in the Even app";
  if (r.status === 403) return "DISABLED\n\nWearables are turned off";
  return `ERROR ${r.status}\n\n${r.body.error || "Request failed"}`;
}

// ----- list -----------------------------------------------------------------

async function loadList() {
  state = "list";
  clearTimeout(refreshTimer);
  if (!sessions.length) await draw("AGENTS\n\nLoading...");
  const r = await api("GET", "/feed");
  if (state !== "list") return;
  if (r.status !== 200) {
    sessions = [];
    selected = -1;
    return draw(errorText(r) + "\n\nTap to retry");
  }
  sessions = r.body.sessions || [];
  alerts = (r.body.alerts || []).length;
  selected = Math.max(0, Math.min(selected, NEW.length + sessions.length - 1));
  refreshTimer = setTimeout(() => state === "list" && !busy && loadList(), 20000);
  return renderList();
}

function renderList() {
  const count = NEW.length + sessions.length;
  const first = Math.max(0, Math.min(selected - 2, count - ROWS));
  const lines = [];
  for (let i = first; i < Math.min(count, first + ROWS); i++) {
    const s = sessions[i - NEW.length];
    const line =
      i < NEW.length
        ? NEW[i] === "note" ? "+ QUICK NOTE" : `+ NEW ${NEW[i].toUpperCase()} TASK`
        : `${s.attention ? "! " : "  "}${s.agent === "devin" ? "D" : "H"} ${s.title}`;
    lines.push((i === selected ? "> " : "  ") + fit(line, COLS - 2));
  }
  const head = "AGENTS" + (alerts ? `   ${alerts} need${alerts === 1 ? "s" : ""} you` : "");
  return draw([head, "", ...lines].join("\n"));
}

// ----- session --------------------------------------------------------------

async function loadSession(page) {
  state = "session";
  clearTimeout(refreshTimer);
  if (!view) await draw("LOADING...");
  const r = await api("GET", `/sessions/${agent}/${id}${QUERY}${page ? `&page=${page}` : ""}`);
  if (state !== "session") return;
  if (r.status !== 200) {
    view = null;
    return draw(errorText(r) + "\n\nTap to retry, double tap for the list");
  }
  view = r.body;
  if (view.page === view.pages) {
    refreshTimer = setTimeout(() => state === "session" && !busy && loadSession(), 10000);
  }
  const head = fit(`${agent === "devin" ? "D" : "H"} ${view.title}`, COLS);
  const status = `${view.status.replaceAll("_", " ").toUpperCase()}  ${view.page}/${view.pages}`;
  return draw([head, status, "", ...view.lines].join("\n"));
}

function renderActions() {
  const label = (a) => (a === "reply" ? "REPLY BY VOICE" : a === "sleep" ? "SLEEP SESSION" : a.toUpperCase());
  return draw(
    [fit(view.title, COLS), "", ...actions.map((a, i) => (i === actionSelected ? "> " : "  ") + label(a))].join("\n"),
  );
}

/** POSTs, then continues; an error stays on screen until tapped. */
async function send(path, body, then) {
  busy = true;
  await draw("SENDING...");
  const r = await api("POST", path, body);
  busy = false;
  if (r.status === 200) return then(r.body);
  state = "session";
  view = null;
  return draw(errorText(r) + "\n\nTap to reload, double tap for the list");
}

function runAction(action) {
  if (action === "refresh") return loadSession();
  if (action === "reply") {
    return dictate("REPLY", (text) => {
      pending = text;
      state = "review";
      return draw(`REPLY\n\n${text}\n\nTAP send / DOUBLE TAP discard`);
    }, () => loadSession());
  }
  return send(`/sessions/${agent}/${id}/action`, { action }, () => (action === "sleep" ? loadList() : loadSession()));
}

// ----- dictation ------------------------------------------------------------

function wav(chunks) {
  const size = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(44 + size);
  const v = new DataView(out.buffer);
  const tag = (at, s) => [...s].forEach((ch, i) => v.setUint8(at + i, ch.charCodeAt(0)));
  tag(0, "RIFF"); v.setUint32(4, 36 + size, true); tag(8, "WAVE"); tag(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  tag(36, "data"); v.setUint32(40, size, true);
  let at = 44;
  for (const c of chunks) out.set(c, at), (at += c.length);
  return out;
}

async function dictate(heading, onText, onCancel) {
  const open = await hud?.audioControl(true, AudioInputSource.Glasses).catch(() => false);
  // The bench fixture ignores the audio, so a browser preview can still walk the flow.
  if (!open && !fixture) {
    await draw("MIC UNAVAILABLE");
    return setTimeout(onCancel, 2500);
  }
  recording = { chunks: open ? [] : [new Uint8Array(RATE)], open, onText, onCancel };
  return draw(`${heading}\n\nLISTENING\n\nTap when done, double tap to cancel`);
}

async function stopDictation(cancel) {
  const { chunks, open, onText, onCancel } = recording;
  recording = null;
  if (open) await hud.audioControl(false).catch(() => false);
  if (cancel) return onCancel();
  // One minute of 16 kHz 16-bit mono is the server's limit.
  const bytes = chunks.reduce((n, c) => n + c.length, 0);
  if (bytes < RATE || bytes > RATE * 2 * 60) {
    await draw(bytes < RATE ? "NOTHING HEARD" : "TOO LONG\n\nKeep it under a minute");
    return setTimeout(onCancel, 2000);
  }
  busy = true;
  await draw("TRANSCRIBING...");
  const r = await api("POST", "/transcribe", wav(chunks));
  busy = false;
  const text = (r.body.text || "").trim();
  if (r.status === 200 && text.length >= 3) return onText(text);
  await draw(r.status === 200 ? "NOTHING HEARD" : errorText(r));
  return setTimeout(onCancel, 2500);
}

// ----- new task and note ----------------------------------------------------

function newItem(kind) {
  if (kind === "note") {
    return dictate("QUICK NOTE", (text) => {
      pending = text;
      state = "note";
      return draw(`NOTE\n\n${text}\n\nTAP save / DOUBLE TAP discard`);
    }, loadList);
  }
  return dictate(`NEW ${kind.toUpperCase()} TASK`, async (text) => {
    busy = true;
    await draw("STAGING...");
    const r = await api("POST", "/drafts" + QUERY, { agent: kind, text });
    busy = false;
    if (r.status !== 200) {
      selected = -1;
      return draw(errorText(r) + "\n\nTap for the list");
    }
    draftId = r.body.id;
    agent = kind;
    state = "confirm";
    return draw(
      [`START ${kind.toUpperCase()} TASK?`, "", ...r.body.lines.slice(0, ROWS), "", "TAP start / DOUBLE TAP cancel"].join("\n"),
    );
  }, loadList);
}

async function confirm() {
  busy = true;
  await draw("STARTING...");
  const r = await api("POST", `/drafts/${draftId}/confirm${QUERY}`);
  busy = false;
  if (r.status === 200 && r.body.sessionId) {
    id = r.body.sessionId;
    view = null;
    return loadSession();
  }
  // Never retried automatically: the session may have started.
  state = "list";
  selected = -1;
  return draw(errorText(r) + "\n\nNot retried. Tap for the list");
}

// ----- input ----------------------------------------------------------------

/** kind: "tap" | "back" | "prev" | "next" */
async function input(kind) {
  if (recording) return kind === "tap" ? stopDictation(false) : kind === "back" ? stopDictation(true) : undefined;
  if (busy) return;
  const step = kind === "next" ? 1 : kind === "prev" ? -1 : 0;
  if (state === "list") {
    const count = NEW.length + sessions.length;
    if (kind === "back") return hud?.shutDownPageContainer(1);
    if (selected < 0) return kind === "tap" ? loadList() : undefined;
    if (step) {
      selected = (selected + step + count) % count;
      return renderList();
    }
    if (selected < NEW.length) return newItem(NEW[selected]);
    ({ agent, id } = sessions[selected - NEW.length]);
    view = null;
    return loadSession();
  }
  if (state === "session") {
    if (kind === "back") return loadList();
    if (!view) return kind === "tap" ? loadSession() : undefined;
    if (kind === "tap") {
      clearTimeout(refreshTimer);
      actions = [...view.actions, "refresh"];
      actionSelected = 0;
      state = "actions";
      return renderActions();
    }
    const page = view.page + step;
    return page >= 1 && page <= view.pages ? loadSession(page) : undefined;
  }
  if (state === "actions") {
    if (kind === "back") return loadSession();
    if (step) {
      actionSelected = (actionSelected + step + actions.length) % actions.length;
      return renderActions();
    }
    return runAction(actions[actionSelected]);
  }
  if (state === "review") {
    if (kind === "tap") return send(`/sessions/${agent}/${id}/reply`, { text: pending }, () => loadSession());
    return kind === "back" ? loadSession() : undefined;
  }
  if (state === "note") {
    if (kind === "tap") {
      return send("/notes", { text: pending }, async () => {
        await draw("SAVED\n\nPlatform Development task created");
        setTimeout(loadList, 1500);
      });
    }
    return kind === "back" ? loadList() : undefined;
  }
  if (state === "confirm") return kind === "tap" ? confirm() : kind === "back" ? loadList() : undefined;
}

// ----- pairing (typed on the phone; the G2 has no camera) --------------------

const pairForm = document.querySelector("#pair");
pairForm.onsubmit = async (event) => {
  event.preventDefault();
  const status = document.querySelector("#pairStatus");
  const r = await api("POST", "/pair", { code: pairForm.code.value, kind: "g2", name: "Even G2" });
  if (r.status === 200 && r.body.token) {
    await saveToken(r.body.token);
    pairForm.code.value = "";
    status.textContent = "Paired.";
    selected = 0;
    return loadList();
  }
  status.textContent = r.status === 401 ? "Code rejected: expired or already used." : errorText(r).replace(/\n+/g, " ");
};

async function connectGlasses() {
  try {
    const bridge = await waitForEvenAppBridge();
    const container = new TextContainerProperty({
      ...target,
      xPosition: 0,
      yPosition: 0,
      width: 576,
      height: 288,
      paddingLength: 4,
      borderWidth: 0,
      borderColor: 5,
      content: "ADAMS AGENTS",
      isEventCapture: 1,
    });
    const code = await bridge.createStartUpPageContainer(
      new CreateStartUpPageContainer({ containerTotalNum: 1, textObject: [container] }),
    );
    if (code !== 0) throw new Error(`G2 startup failed: ${code}`);
    hud = bridge;
    bridge.onEvenHubEvent(({ sysEvent, textEvent, audioEvent }) => {
      if (audioEvent) {
        if (recording?.open && audioEvent.audioPcm?.length) recording.chunks.push(Uint8Array.from(audioEvent.audioPcm));
        return;
      }
      const event = sysEvent || textEvent;
      if (!event) return;
      // The host omits eventType for a plain click (protobuf default 0).
      const type = event.eventType ?? OsEventTypeList.CLICK_EVENT;
      if (type === OsEventTypeList.CLICK_EVENT) void input("tap");
      else if (type === OsEventTypeList.DOUBLE_CLICK_EVENT) void input("back");
      else if (type === OsEventTypeList.SCROLL_TOP_EVENT) void input("prev");
      else if (type === OsEventTypeList.SCROLL_BOTTOM_EVENT) void input("next");
    });
  } catch (e) {
    console.warn("Even Hub unavailable:", e.message);
  }
}

async function start() {
  // Browser preview controls; on the glasses the same actions come from gestures.
  for (const kind of ["prev", "tap", "next", "back"]) {
    document.querySelector(`#${kind}`).onclick = () => void input(kind);
  }
  // In a plain browser the bridge never arrives; do not wait on it for long.
  await Promise.race([connectGlasses(), new Promise((resolve) => setTimeout(resolve, 2000))]);
  await loadToken();
  // Bench only: the simulator has no keyboard path to the pairing form.
  const code = new URLSearchParams(location.search).get("code");
  if (fixture && !token && code) {
    const r = await api("POST", "/pair", { code, kind: "g2", name: "Even G2" });
    if (r.body.token) await saveToken(r.body.token);
  }
  await loadList();
}
void start();
