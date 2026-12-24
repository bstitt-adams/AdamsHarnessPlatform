import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import cards from "./cards.json" with { type: "json" };
import { makeWearablesFixture } from "./wearables-fixture.js";

const repo = "bstitt-adams/AdamsHarnessPlatform";
const prompt = `In ${repo}, add a Recent reports shortcut in /portal/documents.
Filter the existing authorized list to reports created in the past seven days.
Keep existing access rules and local time display. Include a clear reset action.
Test the date boundary and empty results. Work on a new branch, open a PR
against main and summarize tests. Do not merge, deploy, email or modify production data.`;

export function summarize(session) {
  const state = String(session.status || "unknown")
    .replace(/[^a-z_]/gi, "")
    .slice(0, 20);
  const detail = session.status_detail;
  const pr = session.pull_requests?.find((p) =>
    new RegExp(`^https://github\\.com/${repo}/pull/\\d+$`, "i").test(p.pr_url),
  );
  const attention = ["waiting_for_user", "waiting_for_approval"].includes(detail);
  return [
    "DEVIN / " + state.toUpperCase(),
    attention
      ? "Needs input on PC"
      : pr
        ? `PR #${pr.pr_url.split("/").pop()} on PC`
        : "Check session on PC",
    "CI / deploy unverified",
    "Tap to refresh",
  ].join("\n");
}

export function makeBridge({ live = false, sessionId, request = fetch, log = console.log } = {}) {
  const base = `https://api.devin.ai/v3/organizations/${encodeURIComponent(process.env.DEVIN_ORG_ID || "")}/sessions`;
  let step = 0,
    queued = false,
    attempted = false,
    reading = false,
    last = -Infinity;
  let status = "DEVIN / CONNECTING";
  async function api(path, body) {
    const response = await request(base + path, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${process.env.DEVIN_API_KEY}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    });
    if (!response.ok) throw new Error(`Devin HTTP ${response.status}`);
    return response.json();
  }

  async function refresh() {
    if (reading || !sessionId || Date.now() - last < 15000) return;
    reading = true;
    last = Date.now();
    try {
      status = summarize(await api("/" + encodeURIComponent(sessionId)));
    } catch {
      status = "DEVIN / OFFLINE\nStatus unknown\nCheck PC";
    } finally {
      reading = false;
    }
  }

  function card(tap = false) {
    if (!live) {
      if (tap) step = (step + 1) % cards.length;
      return "DEMO / " + cards[step].join("\n");
    }
    if (sessionId) {
      void refresh();
      return status;
    }
    if (attempted) return status;
    if (tap && !queued) {
      queued = true;
      log(`${prompt}\nType START on this PC to create ONE paid session (5 ACU limit), or CANCEL.`);
    }
    return queued
      ? "DRAFT ONLY\nReview prompt on PC\nSTART or CANCEL on PC"
      : "LIVE / " + cards[0].join("\n");
  }

  // Not exposed over HTTP. The glasses can only stage the fixed draft.
  async function decide(command) {
    if (!live || !queued || sessionId || attempted) return;
    if (command === "CANCEL") {
      queued = false;
      return;
    }
    if (command !== "START") return;
    attempted = true;
    status = "DEVIN / STARTING";
    try {
      const s = await api("", { prompt, max_acu_limit: 5, tags: ["adams-hud-pilot"] });
      if (!s.session_id) throw new Error("Missing session ID");
      sessionId = s.session_id;
      log(`Devin session: ${sessionId}. Open Devin Cloud for all actions.`);
      status = summarize(s);
    } catch {
      status = "CREATE NOT CONFIRMED\nCheck Devin on PC\nNo automatic retry";
      log("Check Devin Cloud before attempting another session.");
    }
  }
  return { card, decide };
}

export function server(bridge, previewOrigin) {
  // Optional same-origin QR preview behind an authenticated workstation proxy.
  // The proxy must replace Host with 127.0.0.1:4186. Never bind to the LAN.
  if (
    previewOrigin &&
    (new URL(previewOrigin).origin !== previewOrigin || !previewOrigin.startsWith("https://"))
  ) {
    throw new Error("HUD_PREVIEW_ORIGIN must be a bare HTTPS origin");
  }
  const wearables = makeWearablesFixture();
  return createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const host = req.headers.host;
    if (
      !["127.0.0.1:4186", "localhost:4186"].includes(host) ||
      (req.headers.origin &&
        req.headers.origin !== `http://${host}` &&
        req.headers.origin !== previewOrigin)
    ) {
      res.writeHead(403).end();
      return;
    }
    if (req.url === "/card" && req.headers["x-adams-hud"] === "1" && ["GET", "POST"].includes(req.method)) {
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end(bridge.card(req.method === "POST"));
      return;
    }
    // Fixture for the platform wearables API (agent console on Blade and G2).
    if (req.url.startsWith("/api/wearables/v1/")) {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        if ((size += chunk.length) > 2_000_000) return void res.writeHead(413).end();
        chunks.push(chunk);
      }
      const [status, body] = wearables.route(req.method, req.url, req.headers, Buffer.concat(chunks));
      res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
      return;
    }
    // Small generated portrait so the Blade card shows a real photo path.
    if (req.url === "/avatar.png" && req.method === "GET") {
      res.setHeader("Content-Type", "image/png");
      res.end(Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAYAAADimHc4AAAA60lEQVR42u3cMRWAQAxEwdOCJyzgCZNYAAtQZUmm+AZ2Oi6PtfbzVmFGAABAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIAIDqtuN6HYCC0X+J0X38eITuw8dDTBo/EmHa+HEIE8ePQgAAoGT8GITJ40cgAAAAYPL45QgAAAAAAAAAAAAAAAAAAAAAAN+CAAAA4EXMi5g3YQAA3AW5jHMZ5zbUdbTr6C6fHOLgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADw51x/zhUAAAIAQAAACAAAAQAgAAAEAIC+9wBCsLaQlgscpQAAAABJRU5ErkJggg==",
        "base64"));
      return;
    }
    // Synthetic hardhat-badge fixture for the Blade app (same shape as the real
    // public worker API). Lets the scan->card loop run over USB with no prod calls.
    const scan = req.url.split("?")[0].match(/^\/api\/public\/worker\/([A-Za-z0-9_-]{1,200})\/?$/);
    if (scan && req.method === "GET") {
      res.setHeader("Content-Type", "application/json");
      if (scan[1] === "revoked") {
        res.writeHead(410).end(JSON.stringify({ error: "QR code is inactive or has been revoked" }));
      } else if (scan[1] !== "demo-worker") {
        res.writeHead(404).end(JSON.stringify({ error: "QR code is invalid or no longer active" }));
      } else {
        res.end(JSON.stringify({
          worker: {
            id: "tm-demo-001",
            name: "Test Employee",
            title: "Field Technician",
            status: "active",
            company: "Adams Electric",
            workforceDepartment: "Field Operations",
            businessUnits: [],
            avatar: "/avatar.png",
          },
          certifications: [
            { id: "c1", title: "OSHA 10", category: "Safety", issuingOrganization: "OSHA",
              completionDate: "2026-01-15", expirationDate: "2031-01-15", trainingHours: 10 },
            { id: "c2", title: "CPR/AED", category: "Safety", issuingOrganization: "Red Cross",
              completionDate: "2026-06-01", expirationDate: "2027-06-01", trainingHours: 4 },
            { id: "c3", title: "Aerial Lift", category: "Equipment", issuingOrganization: "",
              completionDate: "2025-11-20", expirationDate: "", trainingHours: 0 },
          ],
        }));
      }
      return;
    }
    const path = req.url.split("?")[0];
    if (req.method === "GET" && ["/", "/hud.js"].includes(path)) {
      const js = path === "/hud.js";
      try {
        res.setHeader("Content-Type", js ? "text/javascript" : "text/html");
        res.end(await readFile(new URL(js ? "./dist/app/hud.js" : "./dist/app/index.html", import.meta.url)));
      } catch {
        res.writeHead(503).end("Run npm run build first.");
      }
      return;
    }
    res.writeHead(404).end();
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const live = process.argv.includes("--live");
  if (live && (!process.env.DEVIN_ORG_ID || !process.env.DEVIN_API_KEY || !process.stdin.isTTY)) {
    throw new Error("Live mode requires an interactive terminal, DEVIN_ORG_ID and DEVIN_API_KEY.");
  }
  const bridge = makeBridge({ live, sessionId: live ? process.env.DEVIN_SESSION_ID : undefined });
  server(bridge, process.env.HUD_PREVIEW_ORIGIN).listen(4186, "127.0.0.1", () =>
    console.log(`${live ? "LIVE" : "DEMO"} http://127.0.0.1:4186`),
  );
  if (live)
    createInterface({ input: process.stdin, output: process.stdout }).on(
      "line",
      (line) => void bridge.decide(line),
    );
}
