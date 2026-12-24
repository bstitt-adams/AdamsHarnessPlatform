import assert from "node:assert/strict";
import { test } from "node:test";
import { attentionKind, deriveAlerts, type AgentSession } from "./alerts";
import { clampInt, paginate, transcriptLines, wrapText } from "./format";
import { DEFAULT_SETTINGS, draftSchema, resolveSettings, titleFrom, underDailyCap, wrapPrompt } from "./policy";
import { hashSecret, isDeviceToken, newDeviceToken, newPairCode, normalizePairCode } from "./tokens";

const session = (over: Partial<AgentSession>): AgentSession => ({
  agent: "devin", id: "devin-1", title: "T", status: "running", prCount: 0, updatedAt: 1000, ...over,
});

test("wrapText never exceeds the column limit and keeps every character", () => {
  const text = "Add a Recent reports filter to supercalifragilisticexpialidocious pages\n\nSecond paragraph.";
  const lines = wrapText(text, 12);
  assert.ok(lines.every((l) => l.length <= 12));
  assert.equal(lines.join("").replace(/\s/g, ""), text.replace(/\s/g, ""));
  assert.ok(lines.includes(""), "paragraph break survives");
});

test("wrapText strips control characters", () => {
  assert.deepEqual(wrapText("a\u0007b\tc\r\nd", 20), ["ab c", "d"]);
});

test("paginate defaults to the newest page and clamps out-of-range pages", () => {
  const lines = Array.from({ length: 25 }, (_, i) => `l${i}`);
  assert.deepEqual(paginate(lines, 10), { page: 3, pages: 3, lines: ["l20", "l21", "l22", "l23", "l24"] });
  assert.equal(paginate(lines, 10, 99).page, 3);
  assert.equal(paginate(lines, 10, 0).page, 1);
  assert.deepEqual(paginate([], 10), { page: 1, pages: 1, lines: [] });
});

test("transcriptLines prefixes the speaker and skips empty messages", () => {
  const lines = transcriptLines([{ source: "user", text: "hi" }, { source: "devin", text: " " }, { source: "devin", text: "ok" }], 30);
  assert.deepEqual(lines, ["USER: hi", "", "DEVIN: ok"]);
});

test("clampInt falls back on junk and bounds the rest", () => {
  assert.equal(clampInt("abc", 1, 10, 5), 5);
  assert.equal(clampInt("999", 1, 10, 5), 10);
  assert.equal(clampInt(null, 1, 10, 5), 1);
});

test("attentionKind ranks waiting above an open pull request", () => {
  assert.equal(attentionKind(session({ detail: "waiting_for_user", prCount: 1 })), "needs_input");
  assert.equal(attentionKind(session({ detail: "waiting_for_approval" })), "needs_approval");
  assert.equal(attentionKind(session({ prCount: 2 })), "pull_request");
  assert.equal(attentionKind(session({ detail: "working" })), null);
  assert.equal(attentionKind(session({ agent: "hermes", status: "waiting_for_approval" })), "needs_approval");
  assert.equal(attentionKind(session({ agent: "hermes", status: "completed" })), "completed");
  assert.equal(attentionKind(session({ agent: "hermes", status: "running" })), null);
});

test("deriveAlerts drops stale sessions and re-alerts on a second pull request", () => {
  const now = 100_000;
  const fresh = session({ prCount: 1, updatedAt: now - 10 });
  const stale = session({ id: "devin-2", detail: "waiting_for_user", updatedAt: now - 90_000 });
  const first = deriveAlerts([fresh, stale], now);
  assert.equal(first.length, 1);
  assert.equal(first[0].id, "devin:devin-1:pull_request:1");
  assert.notEqual(deriveAlerts([{ ...fresh, prCount: 2 }], now)[0].id, first[0].id);
});

test("pair codes round-trip through QR prefix, spacing and look-alike letters", () => {
  const code = newPairCode();
  assert.match(code, /^[0-9A-HJKMNP-TV-Z]{10}$/);
  assert.equal(normalizePairCode(`adams-pair:${code.toLowerCase()}`), code);
  assert.equal(normalizePairCode("O1il-0000 00"), "0111000000");
  assert.equal(normalizePairCode("SHORT"), null);
  assert.equal(normalizePairCode("UUUUUUUUUU"), null);
});

test("device tokens are well-formed and only their hash is comparable", () => {
  const token = newDeviceToken();
  assert.ok(isDeviceToken(token));
  assert.ok(!isDeviceToken(token + "x"));
  assert.ok(!isDeviceToken("cog_" + token.slice(4)));
  assert.match(hashSecret(token), /^[0-9a-f]{64}$/);
  assert.notEqual(hashSecret(token), hashSecret(newDeviceToken()));
});

test("settings default to disabled and fail closed when corrupt", () => {
  assert.equal(resolveSettings(undefined).enabled, false);
  assert.equal(resolveSettings({ enabled: true }).enabled, true);
  assert.deepEqual(resolveSettings({ enabled: true, maxAcu: 9999 }), DEFAULT_SETTINGS);
  assert.equal(resolveSettings({ enabled: true, repo: "not a repo" }).enabled, false);
});

test("daily cap, prompt wrapper and draft validation", () => {
  assert.ok(underDailyCap(9, 10));
  assert.ok(!underDailyCap(10, 10));
  assert.ok(!underDailyCap(0, 0));
  const prompt = wrapPrompt("  fix the date filter ", "o/r");
  assert.match(prompt, /^Repository: o\/r\./);
  assert.match(prompt, /\nfix the date filter\n/);
  assert.match(prompt, /Do not merge, deploy/);
  assert.ok(!draftSchema.safeParse({ agent: "devin", text: "x" }).success);
  assert.ok(!draftSchema.safeParse({ agent: "shell", text: "do it" }).success);
  assert.ok(!draftSchema.safeParse({ agent: "devin", text: "ok then", extra: 1 }).success);
  assert.equal(titleFrom("a".repeat(100)).length, 80);
  assert.equal(titleFrom("first line\nsecond"), "first line");
});
