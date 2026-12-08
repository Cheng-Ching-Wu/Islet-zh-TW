const test = require("node:test");
const assert = require("node:assert");
const { contextOf, short } = require("../src/usage");
const asst = (usage, model = "claude-sonnet-5-5") => ({ type: "assistant", message: { model, usage } });

test("context is the newest assistant turn's prompt size", () => {
  const c = contextOf([{ type: "user" }, asst({ input_tokens: 10, cache_read_input_tokens: 90000, cache_creation_input_tokens: 10000, output_tokens: 5 }), asst({ input_tokens: 1 })]);
  assert.deepStrictEqual([c.tokens, c.limit, c.pct], [100010, 200000, 50]);
});
test("past 200k tokens the window must be the 1M one", () => {
  assert.strictEqual(contextOf([asst({ input_tokens: 400000 })]).pct, 40);
});
test("no usage means no meter", () => {
  assert.strictEqual(contextOf([]), null);
  assert.strictEqual(contextOf(null), null);
  assert.strictEqual(contextOf([asst({}), { type: "user" }]), null);
});
test("short token counts", () => {
  assert.deepStrictEqual([short(950), short(64000), short(1250000)], ["950", "64k", "1.3M"]);
});

const { codexLimits, claudeTurns, tally } = require("../src/usage");
test("codex limits come from the newest rate_limits line", () => {
  const line = pct => JSON.stringify({ timestamp: "2026-11-16T13:00:00Z", type: "event_msg", payload: { type: "token_count", rate_limits: { primary: { used_percent: pct, window_minutes: 300, resets_at: 1794851700 }, secondary: { used_percent: 5, window_minutes: 10080, resets_at: 1795232100 } } } });
  const l = codexLimits([line(3), line(11), "{}"].join("\n"));
  assert.deepStrictEqual([l.session.pct, l.week.pct, l.session.resetsAt], [11, 5, 1794851700000]);
  assert.strictEqual(codexLimits("nothing"), null);
});
test("claude usage dedupes replies and splits 5 h / 7 day windows", () => {
  const now = Date.parse("2026-11-18T12:00:00Z");
  const e = (id, ts, n) => JSON.stringify({ type: "assistant", timestamp: ts, message: { id, usage: { input_tokens: n, output_tokens: 0 } } });
  const turns = claudeTurns([e("a", "2026-11-18T11:00:00Z", 100), e("a", "2026-11-18T11:00:00Z", 100), e("b", "2026-11-15T11:00:00Z", 50), e("c", "2026-11-01T11:00:00Z", 999)].join("\n"));
  assert.deepStrictEqual(tally(turns, now), { session: { tokens: 100, turns: 1 }, week: { tokens: 150, turns: 2 } });
});
test("claude plan limits from the usage endpoint", () => {
  const { claudeLimits } = require("../src/usage");
  const l = claudeLimits({ five_hour: { utilization: 13.0, resets_at: "2026-11-18T18:10:00Z" }, seven_day: { utilization: 47.4 } });
  assert.deepStrictEqual([l.session.pct, l.week.pct, l.week.resetsAt], [13, 47, null]);
  assert.strictEqual(claudeLimits({}), null);
});

// ---- zh-TW fork: plan-limit alerts (src/limit-alerts.js), fed by codexLimits ----
const fs = require("fs");
const os = require("os");
const path = require("path");
const { decide, create } = require("../src/limit-alerts");

const NOW = Date.parse("2026-12-08T10:00:00Z");
const H = 3600 * 1000;
const win = (pct, resetsInH) => ({ pct, resetsAt: NOW + resetsInH * H });

test("below 80% alerts nothing but remembers the window", () => {
  const d = decide({}, { session: win(42, 3) }, NOW);
  assert.deepStrictEqual(d.alerts, []);
  assert.deepStrictEqual(d.state.session, { resetsAt: NOW + 3 * H, level: 0 });
});

test("passing 80% alerts once, and passing 95% alerts again", () => {
  let d = decide({}, { session: win(81, 3) }, NOW);
  assert.deepStrictEqual(d.alerts.map(a => [a.key, a.level, a.pct]), [["session", 80, 81]]);
  d = decide(d.state, { session: win(88, 3) }, NOW);
  assert.deepStrictEqual(d.alerts, []);
  d = decide(d.state, { session: win(96, 3) }, NOW);
  assert.deepStrictEqual(d.alerts.map(a => a.level), [95]);
  d = decide(d.state, { session: win(99, 3) }, NOW);
  assert.deepStrictEqual(d.alerts, []);
});

test("jumping straight past 95% gives one alert, not two", () => {
  const d = decide({}, { week: win(97, 50) }, NOW);
  assert.deepStrictEqual(d.alerts.map(a => [a.key, a.level]), [["week", 95]]);
});

test("a new window alerts again; a slightly drifting resetsAt is the same window", () => {
  let d = decide({}, { session: win(85, 3) }, NOW);
  d = decide(d.state, { session: { pct: 86, resetsAt: NOW + 3 * H + 60000 } }, NOW);
  assert.deepStrictEqual(d.alerts, [], "a minute of drift is the same window");
  d = decide(d.state, { session: win(82, 8) }, NOW);
  assert.deepStrictEqual(d.alerts.map(a => a.level), [80], "a later reset time is a new window");
});

test("a window that already reset is ignored as stale", () => {
  const d = decide({}, { session: { pct: 99, resetsAt: NOW - 1000 } }, NOW);
  assert.deepStrictEqual(d.alerts, []);
  assert.strictEqual(d.state.session, undefined);
});

test("without resetsAt, a drop below the last level starts a new window", () => {
  let d = decide({}, { week: { pct: 90, resetsAt: null } }, NOW);
  assert.strictEqual(d.alerts.length, 1);
  d = decide(d.state, { week: { pct: 91, resetsAt: null } }, NOW);
  assert.strictEqual(d.alerts.length, 0);
  d = decide(d.state, { week: { pct: 10, resetsAt: null } }, NOW);
  d = decide(d.state, { week: { pct: 83, resetsAt: null } }, NOW);
  assert.strictEqual(d.alerts.length, 1);
});

test("no limits, or limits without numbers, change nothing", () => {
  assert.deepStrictEqual(decide({ x: 1 }, null, NOW), { state: { x: 1 }, alerts: [] });
  assert.deepStrictEqual(decide({}, { session: { pct: NaN } }, NOW).alerts, []);
});

test("the watcher keeps its state on disk, so a restart doesn't repeat an alert", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "islet-limits-"));
  const file = path.join(dir, "codex-limit-alerts.json");
  const seen = [];
  const read = async () => ({ session: { pct: 90, resetsAt: Date.now() + 2 * H } });
  await create(file, read, a => seen.push(a.level)).check();
  await create(file, read, a => seen.push(a.level)).check();
  assert.deepStrictEqual(seen, [80]);
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---- zh-TW fork: Codex limits from chatgpt.com (usage.codexServerLimits) ----
const { codexServerLimits } = require("../src/usage");
test("Codex server usage: windows are told apart by their length, reset_at is epoch seconds", () => {
  const now = Date.parse("2026-12-08T07:00:00Z");
  const j = { plan_type: "plus", rate_limit: { allowed: true, limit_reached: false,
    primary_window: { used_percent: 14, limit_window_seconds: 18000, reset_after_seconds: 3600, reset_at: 1796720400 },
    secondary_window: { used_percent: 32.4, limit_window_seconds: 604800, reset_after_seconds: 200000, reset_at: 1796916800 } } };
  assert.deepStrictEqual(codexServerLimits(j, now), {
    session: { pct: 14, resetsAt: 1796720400000 }, week: { pct: 32, resetsAt: 1796916800000 }, at: now, source: "server" });
});
test("Codex server usage: reset_after_seconds stands in for reset_at, and order decides without a length", () => {
  const now = 1000;
  const j = { rate_limit: { primary_window: { used_percent: 50, reset_after_seconds: 60 }, secondary_window: { used_percent: 120 } } };
  assert.deepStrictEqual(codexServerLimits(j, now), { session: { pct: 50, resetsAt: 61000 }, week: { pct: 100, resetsAt: null }, at: now, source: "server" });
});
test("Codex server usage: an answer without windows is no answer", () => {
  assert.strictEqual(codexServerLimits({ rate_limit: null }), null);
  assert.strictEqual(codexServerLimits({ detail: "Unauthorized" }), null);
  assert.strictEqual(codexServerLimits(null), null);
});
