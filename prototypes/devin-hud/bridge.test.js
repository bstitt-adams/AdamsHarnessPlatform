import test from "node:test";
import assert from "node:assert/strict";
import { get, request } from "node:http";
import { makeBridge, server, summarize } from "./bridge.js";
import cards from "./cards.json" with { type: "json" };

test("offline sequence wraps without calling Devin", async () => {
  const b = makeBridge({ request: () => assert.fail("unexpected remote call") });
  assert.match(b.card(), /DEMO \/ DRAFT/);
  for (const [state] of cards.slice(1)) assert.ok(b.card(true).startsWith(`DEMO / ${state}\n`));
  await b.decide("START");
  assert.match(b.card(true), /DEMO \/ DRAFT/);
});

test("taps only stage; cancel and duplicate approval cannot start extra work", async () => {
  const calls = [];
  const b = makeBridge({
    live: true,
    log: () => {},
    request: async (url, init) => {
      calls.push(init);
      return Response.json({ session_id: "test", status: "running" });
    },
  });
  b.card(true);
  await b.decide("CANCEL");
  await b.decide("START");
  b.card(true);
  b.card(true);
  assert.equal(calls.length, 0);
  await Promise.all([b.decide("START"), b.decide("START")]);
  assert.equal(calls.length, 1);
  const body = JSON.parse(calls[0].body);
  assert.match(body.prompt, /bstitt-adams\/AdamsHarnessPlatform/);
  assert.equal(body.max_acu_limit, 5);
});

test("unknown create result never retries and never displays API errors", async () => {
  let count = 0;
  const b = makeBridge({
    live: true,
    log: () => {},
    request: async () => {
      count++;
      throw Error("private");
    },
  });
  b.card(true);
  await b.decide("START");
  assert.match(b.card(true), /^CREATE NOT CONFIRMED/);
  await b.decide("START");
  assert.equal(count, 1);
});

test("show only Adams PR numbers and never infer a successful deployment", () => {
  const card = summarize({
    status: "exit",
    title: "private",
    pull_requests: [
      { pr_url: "https://github.com/other/project/pull/79" },
      { pr_url: "https://github.com/bstitt-adams/AdamsHarnessPlatform/pull/24" },
    ],
  });
  assert.match(card, /PR #24/);
  assert.doesNotMatch(card, /private|79/);
  assert.match(card, /unverified/);
});

test("existing session mode is read-only and poll requests coalesce", async () => {
  const calls = [];
  const b = makeBridge({
    live: true,
    sessionId: "test",
    request: async (_, init) => {
      calls.push(init.method);
      return Response.json({ status: "running", status_detail: "waiting_for_user" });
    },
  });
  b.card(true);
  b.card(true);
  await b.decide("START");
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(b.card(), /Needs input/);
  assert.deepEqual(calls, ["GET"]);
});

test("reject non-HTTPS preview origins", () => {
  assert.throws(() => server(makeBridge(), "http://example.invalid"), /HTTPS/);
});

test("badge fixture mirrors the public worker API shape", async () => {
  const http = server(makeBridge()).listen(0, "127.0.0.1");
  await new Promise(r => http.once("listening", r));
  const port = http.address().port;
  try {
    // The bridge only serves 127.0.0.1:4186 hosts — spoof Host like the
    // adb-reverse tunnel does, on an ephemeral port.
    const call = (path, method = "GET") => new Promise((resolve, reject) => {
      const req = request(
        { host: "127.0.0.1", port, path, method, headers: { host: "127.0.0.1:4186" } },
        res => { res.resume(); res.on("end", () => resolve(res.statusCode)); },
      );
      req.on("error", reject);
      req.end();
    });
    const json = path => new Promise((resolve, reject) => {
      get({ host: "127.0.0.1", port, path, headers: { host: "127.0.0.1:4186" } }, res => {
        let body = "";
        res.on("data", c => body += c);
        res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(body) }));
      }).on("error", reject);
    });
    const ok = await json("/api/public/worker/demo-worker");
    assert.equal(ok.status, 200);
    assert.equal(ok.body.worker.name, "Test Employee");
    assert.equal(ok.body.certifications.length, 3);
    assert.ok(ok.body.certifications.every(c => "expirationDate" in c && "title" in c));
    assert.equal((await json("/api/public/worker/revoked")).status, 410);
    assert.equal((await json("/api/public/worker/unknown")).status, 404);
    // POST to a worker path must not leak through the fixture.
    assert.equal(await call("/api/public/worker/demo-worker", "POST"), 404);
  } finally {
    http.close();
  }
});
