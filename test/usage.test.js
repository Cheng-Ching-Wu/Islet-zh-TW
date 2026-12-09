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
const codexActivity = require("../src/codex-activity");
const geminiActivity = require("../src/gemini-activity");
const geminiQuota = require("../src/gemini-quota");
const { readValue } = require("../src/leveldb-value");
const copilotUsage = require("../src/copilot-usage");

const NOW = Date.parse("2026-12-08T10:00:00Z");
const H = 3600 * 1000;
const win = (pct, resetsInH) => ({ pct, resetsAt: NOW + resetsInH * H });

const copilotRow = grossQuantity => ({ product: "Copilot AI Credits", unitType: "ai-credits", grossQuantity, netQuantity: 0 });

test("Copilot reports the UTC billing month and aggregates billed usage records by credit units", () => {
  const dec = copilotUsage.billingMonth(Date.parse("2026-12-31T23:59:59Z"));
  assert.deepStrictEqual(dec, { year: 2026, month: 12, resetsAt: Date.parse("2027-01-01T00:00:00Z") });
  const report = { timePeriod: { year: 2026, month: 12 }, usageItems: [copilotRow(12.5), copilotRow(0.25), { product: "GitHub Advanced Security", grossQuantity: 700 }] };
  assert.deepStrictEqual(copilotUsage.parseUsage(report, dec, NOW), { at: NOW, resetsAt: dec.resetsAt, credits: 12.75, reported: true });
  assert.strictEqual(copilotUsage.parseUsage({ usageItems: [] }, dec, NOW).reported, false);
  assert.strictEqual(copilotUsage.parseUsage({ usageItems: [copilotRow(0)] }, dec, NOW).reported, true);
  assert.strictEqual(copilotUsage.parseUsage({ usageItems: [copilotRow("12")] }, dec, NOW), null);
  assert.strictEqual(copilotUsage.parseUsage({ ...report, timePeriod: { year: 2026, month: 11 } }, dec, NOW), null);
});

function copilotFixture(t, fetcher) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "islet-copilot-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "copilot-usage.json");
  const token = "github_pat_fixture_token_not_a_real_secret";
  const storage = {
    isEncryptionAvailable: () => true,
    encryptString: value => Buffer.from(value.split("").reverse().join("")),
    decryptString: value => value.toString().split("").reverse().join(""),
  };
  let time = NOW;
  const options = { file, storage, fetcher, clock: () => time };
  return { file, token, options, client: copilotUsage.create(options), advance: ms => { time += ms; } };
}

test("Copilot connects to GitHub, restores the encrypted connection, and retains the last reading on failure", async t => {
  const calls = [];
  let usage = Response.json({ usageItems: [copilotRow(34.25)] });
  const fx = copilotFixture(t, async (url, options) => {
    calls.push({ url, options });
    return url.endsWith("/user") ? Response.json({ login: "test-user" }) : usage;
  });
  assert.strictEqual((await fx.client.connect(fx.token)).snapshot.credits, 34.25);
  assert.deepStrictEqual(calls.map(c => c.url), ["https://api.github.com/user", "https://api.github.com/users/test-user/settings/billing/ai_credit/usage?year=2026&month=12"]);
  assert.ok(calls.every(c => c.options.headers.Authorization === `Bearer ${fx.token}` && c.options.redirect === "error"));
  const disk = fs.readFileSync(fx.file, "utf8");
  assert.ok(JSON.parse(disk).encryptedToken);
  for (const value of [disk, JSON.stringify(fx.client.view())]) assert.ok(!value.includes(fx.token));
  assert.ok(!("encryptedToken" in fx.client.view()));
  assert.strictEqual(await fx.client.refresh(), null);
  const restored = copilotUsage.create(fx.options);
  assert.strictEqual(restored.view().snapshot.credits, 34.25);
  usage = new Response(null, { status: 503 });
  assert.strictEqual((await restored.refresh()).status, "network");
  assert.strictEqual(restored.view().snapshot.credits, 34.25);
  assert.strictEqual(await restored.refresh(), null);
});

test("Copilot refuses invalid tokens and fails closed when secure storage is unavailable", async t => {
  let calls = 0;
  const fx = copilotFixture(t, async () => { calls++; return new Response(null, { status: 401 }); });
  assert.strictEqual((await fx.client.connect("not a token")).error, "invalidToken");
  const unavailable = copilotUsage.create({ ...fx.options, storage: { isEncryptionAvailable: () => false } });
  assert.strictEqual((await unavailable.connect(fx.token)).error, "storage");
  assert.strictEqual(calls, 0);
  assert.strictEqual((await fx.client.connect(fx.token)).error, "unauthorized");
  assert.strictEqual(fs.existsSync(fx.file), false);
});

test("Copilot refreshes on month rollover and honors GitHub's Retry-After, including manual refresh", async t => {
  const calls = [];
  let rateLimited = false;
  const fx = copilotFixture(t, async url => {
    calls.push(url);
    if (url.endsWith("/user")) return Response.json({ login: "test-user" });
    return rateLimited ? new Response(null, { status: 429, headers: { "Retry-After": "900" } }) : Response.json({ usageItems: [copilotRow(2)] });
  });
  fx.advance(Date.parse("2026-12-31T23:59:50Z") - NOW);
  await fx.client.connect(fx.token);
  fx.advance(20_000);
  rateLimited = true;
  assert.strictEqual((await fx.client.refresh()).status, "limited");
  assert.match(calls.at(-1), /year=2027&month=1$/);
  assert.strictEqual((await fx.client.refresh(true)).error, "limited");
  assert.strictEqual(calls.length, 3);
  fx.advance(901_000);
  rateLimited = false;
  assert.strictEqual((await fx.client.refresh()).snapshot.resetsAt, Date.parse("2027-02-01T00:00:00Z"));
});

test("Disconnecting Copilot removes the connection and discards an in-flight refresh", async t => {
  let finish, block = false;
  const fx = copilotFixture(t, async url => {
    if (url.endsWith("/user")) return Response.json({ login: "test-user" });
    if (!block) return Response.json({ usageItems: [copilotRow(2)] });
    return new Promise(resolve => { finish = resolve; });
  });
  await fx.client.connect(fx.token);
  block = true;
  const pending = fx.client.refresh(true);
  assert.strictEqual(fx.client.disconnect().connected, false);
  finish(Response.json({ usageItems: [copilotRow(3)] }));
  assert.strictEqual(await pending, null);
  assert.strictEqual(fs.existsSync(fx.file), false);
  assert.strictEqual(fx.client.view().connected, false);
});

const codexId = "01234567-89ab-cdef-0123-456789abcdef";
const rolloutHead = (source = "vscode") => JSON.stringify({ type: "session_meta", payload: { id: codexId, cwd: path.resolve("example"), source } });
const rolloutEvent = (type, timestamp = NOW) => `${JSON.stringify({ type: "event_msg", timestamp: new Date(timestamp).toISOString(), payload: { type, message: "private conversation" } })}\n`;

test("Codex activity projects lifecycle metadata without exposing chat contents", () => {
  const start = rolloutEvent("task_started");
  const user = rolloutEvent("user_message", NOW + 1000);
  assert.deepStrictEqual(codexActivity.parseRollout(rolloutHead(), start + user), {
    id: codexId, cwd: path.resolve("example"), status: "working", changedAt: NOW, time: NOW + 1000,
  });
  for (const event of ["task_complete", "turn_aborted"]) {
    assert.strictEqual(codexActivity.parseRollout(rolloutHead(), start + rolloutEvent(event, NOW + 2000) + "{incomplete").status, "done");
  }
  assert.strictEqual(codexActivity.parseRollout(rolloutHead({ subagent: "thread_spawn" }), start), null);
  assert.strictEqual(codexActivity.parseRollout(rolloutHead(), user), null);
});

test("Codex activity reads appends even with an unchanged last-write time and expires by event time", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "islet-codex-activity-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, "2026", "12", "08");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `rollout-${codexId}.jsonl`);
  fs.writeFileSync(file, rolloutHead() + "\n" + rolloutEvent("task_started"));
  const old = new Date(NOW - H);
  fs.utimesSync(file, old, old);
  const recent = codexActivity.create(root);
  assert.strictEqual((await recent(NOW + 1000))[0].status, "working");
  fs.appendFileSync(file, rolloutEvent("task_complete", NOW + 2000));
  fs.utimesSync(file, old, old);
  assert.strictEqual((await recent(NOW + 3000))[0].status, "done");
  assert.deepStrictEqual(await recent(NOW + H), []);
});

test("Codex hooks keep permission status until a newer turn transition", () => {
  const hook = { status: "waiting", at: NOW + 1000 };
  assert.strictEqual(codexActivity.shouldUseRollout({ status: "working", changedAt: NOW }, hook), false);
  assert.strictEqual(codexActivity.shouldUseRollout({ status: "done", changedAt: NOW + 2000 }, hook), true);
  assert.strictEqual(codexActivity.shouldUseRollout({ status: "working", changedAt: NOW }, null), true);
});

test("Gemini usage accepts copied Chinese and English usage and keeps the windows separate", () => {
  const pasted = "目前用量\n已使用 28.5%\n重設時間：下午 6:00\nWeekly cap\n4% used\nResets on Monday";
  assert.deepStrictEqual(geminiQuota.parse(pasted, NOW), {
    at: NOW, metrics: { current: { pct: 28.5, reset: "下午 6:00" }, weekly: { pct: 4, reset: "on Monday" } },
  });
  assert.deepStrictEqual(geminiQuota.parse("Current usage\nWeekly cap\n4% used", NOW).metrics, { weekly: { pct: 4, reset: "" } });
  assert.strictEqual(geminiQuota.parse("Current usage\n270% used"), null);
  assert.strictEqual(geminiQuota.parse("Usage page\n38% used"), null);
});

test("Gemini Chrome snapshots publish only validated usage windows and their capture time", () => {
  const raw = { fetchedAt: NOW, currentUsage: "0", currentResetAt: null, currentReset: "", weeklyUsage: "17.5", weeklyResetAt: NOW + H, accountIndex: 2, tierText: "Pro" };
  assert.deepStrictEqual(geminiQuota.parseExtension(raw, NOW), {
    source: "chrome", at: NOW, metrics: { current: { pct: 0, reset: "", resetsAt: null }, weekly: { pct: 17.5, reset: "", resetsAt: NOW + H } },
  });
  assert.strictEqual(geminiQuota.parseExtension({ ...raw, fetchedAt: NOW + H }, NOW), null);
  assert.strictEqual(geminiQuota.parseExtension({ ...raw, currentUsage: "", weeklyUsage: "150" }, NOW), null);
  assert.strictEqual(geminiQuota.chromeProfile("../Profile 2"), false);
});

const levelKey = "gemini_ext_usage_snapshot";
function varint(n) {
  const bytes = [];
  while (n >= 128) { bytes.push(n % 128 + 128); n = Math.floor(n / 128); }
  return Buffer.from([...bytes, n]);
}
function levelField(value) { return Buffer.concat([varint(value.length), Buffer.from(value)]); }
function levelChecksum(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0x82f63b78 : 0);
  }
  crc = (~crc) >>> 0;
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32LE(((crc >>> 15 | crc << 17) + 0xa282ead8) >>> 0);
  return checksum;
}
function levelLogRecord(type, payload) {
  const length = Buffer.alloc(2);
  length.writeUInt16LE(payload.length);
  const kind = Buffer.from([type]);
  return Buffer.concat([levelChecksum(Buffer.concat([kind, payload])), length, kind, payload]);
}
function levelBatch(sequence, key, value) {
  const head = Buffer.alloc(13);
  head.writeBigUInt64LE(BigInt(sequence));
  head.writeUInt32LE(1, 8);
  head[12] = value === null ? 0 : 1;
  return Buffer.concat([head, levelField(key), ...(value === null ? [] : [levelField(value)])]);
}
function levelFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "islet-gemini-extension-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const id = new URL(geminiQuota.EXTENSION_URL).pathname.split("/").at(-1);
  const profile = path.join(root, "Profile 2");
  fs.mkdirSync(path.join(profile, "Extensions", id), { recursive: true });
  const db = path.join(profile, "Local Extension Settings", id);
  fs.mkdirSync(db, { recursive: true });
  fs.writeFileSync(path.join(db, "CURRENT"), "MANIFEST-000001\n");
  return { root, db, write: (name, bytes) => fs.writeFileSync(path.join(db, name), bytes) };
}

test("Gemini Chrome reads selected extension records from fragmented logs and honors deletions", async t => {
  const { root, db, write } = levelFixture(t);
  assert.deepStrictEqual(await geminiQuota.extensionProfiles(root), ["Profile 2"]);
  assert.deepStrictEqual(await geminiQuota.readExtension("Default", root), { status: "missing" });
  write("MANIFEST-000001", levelLogRecord(1, Buffer.from([2, 3])));
  const snapshot = JSON.stringify({ currentUsage: "30", weeklyUsage: "0", fetchedAt: NOW });
  const fragmented = levelBatch(8, levelKey, snapshot);
  const prior = levelLogRecord(1, levelBatch(7, "unrelated", "x".repeat(32710)));
  const firstSize = 32768 - prior.length - 7;
  const records = Buffer.concat([prior, levelLogRecord(2, fragmented.subarray(0, firstSize)), levelLogRecord(4, fragmented.subarray(firstSize))]);
  write("000003.log", Buffer.concat([records, Buffer.from([0, 1])]));
  const result = await geminiQuota.readExtension("Profile 2", root);
  assert.strictEqual(result.status, "ready");
  assert.strictEqual(result.snapshot.metrics.current.pct, 30);
  write("000003.log", Buffer.concat([records, levelLogRecord(1, levelBatch(9, levelKey, null))]));
  assert.deepStrictEqual(await geminiQuota.readExtension("Profile 2", root), { status: "waiting" });
  assert.strictEqual(await readValue(db, levelKey), null);
});

function levelTable(key, value, sequence) {
  const tag = Buffer.alloc(8);
  tag.writeBigUInt64LE((BigInt(sequence) << 8n) | 1n);
  const internalKey = Buffer.concat([Buffer.from(key), tag]);
  const entry = (name, contents) => Buffer.concat([varint(0), varint(name.length), varint(contents.length), name, contents, Buffer.from([0, 0, 0, 0, 1, 0, 0, 0])]);
  const block = (bytes, compression) => {
    const payload = Buffer.concat([bytes, Buffer.from([compression])]);
    return Buffer.concat([payload, levelChecksum(payload)]);
  };
  const clear = entry(internalKey, Buffer.from(value));
  const span = clear.length <= 60 ? Buffer.from([(clear.length - 1) << 2]) : Buffer.from([240, clear.length - 1]);
  const compressed = Buffer.concat([varint(clear.length), span, clear]);
  const data = block(compressed, 1);
  const index = block(entry(internalKey, Buffer.concat([varint(0), varint(compressed.length)])), 0);
  const footer = Buffer.alloc(48);
  Buffer.concat([varint(data.length), varint(0), varint(data.length), varint(index.length - 5)]).copy(footer);
  footer.writeBigUInt64LE(0xdb4775248b80fb57n, 40);
  return { bytes: Buffer.concat([data, index, footer]), internalKey };
}

test("Gemini Chrome reads compressed LevelDB tables and skips obsolete files", async t => {
  const { db, write } = levelFixture(t);
  const { bytes, internalKey } = levelTable(levelKey, '{"currentUsage":"14"}', 5);
  const edit = Buffer.concat([Buffer.from([2, 7, 7, 0, 5]), varint(bytes.length), levelField(internalKey), levelField(internalKey)]);
  write("MANIFEST-000001", levelLogRecord(1, edit));
  write("000005.ldb", bytes);
  write("000004.ldb", levelTable(levelKey, '{"currentUsage":"90"}', 90).bytes);
  write("000006.log", levelLogRecord(1, levelBatch(100, levelKey, null)));
  assert.deepStrictEqual(JSON.parse(await readValue(db, levelKey)), { currentUsage: "14" });
  write("000007.log", levelLogRecord(1, levelBatch(6, levelKey, null)));
  assert.strictEqual(await readValue(db, levelKey), null);
});

test("Gemini activity consumes legacy history and append-only patches without conversation text", () => {
  const meta = { sessionId: "gemini-a", projectHash: "project" };
  const user = { id: "u", type: "user", timestamp: new Date(NOW).toISOString(), content: "private prompt" };
  const model = { id: "m", type: "gemini", timestamp: new Date(NOW + 2000).toISOString(), toolCalls: [{ id: "t", status: "executing", args: { secret: true } }] };
  const legacy = JSON.stringify({ ...meta, messages: [user, model] });
  assert.deepStrictEqual(geminiActivity.parseSession(legacy, false), { id: "gemini-a", time: NOW + 2000, pending: true });
  const output = { $patch: { id: "m", toolCalls: [{ id: "t", result: [{ text: "private output" }] }] } };
  const jsonl = [meta, user, model, output].map(row => JSON.stringify(row)).join("\n");
  assert.deepStrictEqual(geminiActivity.parseSession(jsonl + "\n{partial", true), { id: "gemini-a", time: NOW + 2000, pending: false });
  assert.strictEqual(geminiActivity.parseSession(JSON.stringify({ ...meta, kind: "subagent", messages: [user] }), false), null);
});

test("Gemini shows recent pending and finished sessions without reviving old pending turns", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "islet-gemini-activity-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, "workspace", "chats");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "session-fixture.jsonl");
  const meta = { sessionId: "test", projectHash: "project" };
  const record = type => JSON.stringify({ id: type, type, timestamp: new Date(NOW).toISOString() });
  fs.writeFileSync(file, `${JSON.stringify(meta)}\n${record("user")}\n`);
  const check = geminiActivity.create(root);
  fs.utimesSync(file, new Date(NOW), new Date(NOW));
  assert.strictEqual((await check(NOW + 1000))[0].status, "working");
  assert.deepStrictEqual(await check(NOW + 120_000), []);
  fs.appendFileSync(file, record("gemini") + "\n");
  fs.utimesSync(file, new Date(NOW), new Date(NOW));
  assert.strictEqual((await check(NOW + 121_000))[0].status, "done");
});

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
