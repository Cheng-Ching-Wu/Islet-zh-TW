// zh-TW fork: the iPhone tab (src/iphone-protocol.js, src/iphone.js)
const test = require("node:test");
const assert = require("node:assert");
const { EventEmitter } = require("events");
const p = require("../src/iphone-protocol");
const iphone = require("../src/iphone");

const le32 = n => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const hex = a => Buffer.from(a).toString("hex");
const attr = (id, text) => { const b = Buffer.from(text, "utf8"); return [id, b.length & 255, b.length >> 8, ...b]; };
// a Data Source answer for p.askAttributes, in the order it asks
const answer = (uid, { app = "", title = "", subtitle = "", message = "", date = "", positive = "", negative = "" } = {}) =>
  hex([0, ...le32(uid), ...attr(0, app), ...attr(1, title), ...attr(2, subtitle), ...attr(3, message), ...attr(5, date), ...attr(6, positive), ...attr(7, negative)]);
const source = (event, uid, { flags = 0, category = 4 } = {}) => hex([event, flags, category, 1, ...le32(uid)]);

test("Notification Source events: kind, category, flags and uid", () => {
  assert.deepStrictEqual(p.parseNotificationSource(source(0, 70000, { flags: 1 | 4 | 8, category: 1 })),
    { event: "added", category: "incomingCall", count: 1, uid: 70000, silent: true, important: false, old: true, hasPositive: true, hasNegative: false });
  assert.strictEqual(p.parseNotificationSource(source(2, 3)).event, "removed");
  assert.strictEqual(p.parseNotificationSource("0001"), null);
  assert.strictEqual(p.parseNotificationSource("zz"), null);
});

test("asking for a notification's attributes, and its action", () => {
  // command 0, uid 16 little-endian, then app, title(64), subtitle(64), message(300), date, positive, negative labels
  assert.strictEqual(p.askAttributes(16), "0010000000" + "00" + "014000" + "024000" + "032c01" + "05" + "06" + "07");
  assert.strictEqual(p.performAction(16, true), "021000000001");
  assert.strictEqual(p.performAction(16, false), "021000000000");
});

test("Data Source answers are put back together from pieces, one or several at a time", () => {
  const ds = new p.DataSource();
  const a = answer(16, { app: "com.apple.reminders", title: "買牛奶", message: "下班順路", date: "20261210T155000" });
  assert.deepStrictEqual(ds.push(a.slice(0, 20)), []);
  assert.deepStrictEqual(ds.push(a.slice(20, 42)), []);
  const [n] = ds.push(a.slice(42));
  assert.strictEqual(n.uid, 16);
  assert.strictEqual(n.app, "com.apple.reminders");
  assert.strictEqual(n.title, "買牛奶");
  assert.strictEqual(n.message, "下班順路");
  assert.strictEqual(p.ancsDate(n.date), new Date(2026, 11, 10, 15, 50, 0).getTime());
  const two = ds.push(answer(1, { title: "a" }) + answer(2, { title: "b" }));
  assert.deepStrictEqual(two.map(x => [x.uid, x.title]), [[1, "a"], [2, "b"]]);
  assert.deepStrictEqual(ds.push("ff0102"), []);            // junk is dropped, and what follows still reads
  assert.strictEqual(ds.push(answer(3)).length, 1);
});

test("app names: known bundle ids, and the last part of others", () => {
  assert.strictEqual(p.appName("jp.naver.line"), "LINE");
  assert.strictEqual(p.appName("com.apple.MobileSMS"), "Messages");
  assert.strictEqual(p.appName("com.example.coolApp"), "CoolApp");
  assert.strictEqual(p.appName(""), "iPhone");
});

test("AMS: entity updates and attribute reads build what's playing; the position runs on while it plays", () => {
  const eu = (entity, a, text, flags = 0) => hex([entity, a, flags, ...Buffer.from(text, "utf8")]);
  let s = p.applyEntity({}, eu(0, 1, "1,1.0,30.5"), 1000);
  s = p.applyEntity(s, eu(2, 3, "200"));
  s = p.applyEntity(s, eu(0, 2, "0.4375"));
  s = p.applyEntity(s, eu(0, 0, "YouTube"));
  s = p.applyAttribute(s, "0202", Buffer.from("標題").toString("hex"));
  s = p.applyAttribute(s, "0200", Buffer.from("頻道").toString("hex"));
  assert.deepStrictEqual({ ...s }, { playing: true, rate: 1, elapsed: 30.5, at: 1000, duration: 200, volume: 0.4375, player: "YouTube", title: "標題", artist: "頻道" });
  assert.strictEqual(p.position(s, 11000), 40.5);
  assert.strictEqual(p.position(s, 1e9), 200);              // never past the end
  const paused = p.applyEntity(s, eu(0, 1, "0,0.0,41.0"), 5000);
  assert.strictEqual(paused.playing, false);
  assert.strictEqual(p.position(paused, 99999), 41);
  assert.strictEqual(p.truncated(eu(2, 2, "long…", 1)), "0202"); // cut short: read the whole value
  assert.strictEqual(p.truncated(eu(2, 2, "short")), null);
  assert.deepStrictEqual(p.READ_NOW, ["0202", "0200", "0201", "0203", "0000", "0002"]);
});

// ---- the main-process side, with a stand-in helper ----
function harness() {
  const sent = [], popups = [], written = [], children = [];
  let t = 1000;
  const spawn = () => {
    const c = new EventEmitter();
    c.stdout = new EventEmitter(); c.stderr = new EventEmitter();
    c.stdin = { write: l => written.push(l.trim()) };
    c.kill = () => { c.killed = true; };
    children.push(c);
    return c;
  };
  const m = iphone.create({ spawn, send: v => sent.push(v), popup: n => popups.push(n), now: () => t });
  const say = o => children.at(-1).stdout.emit("data", Buffer.from(JSON.stringify(o) + "\n"));
  return { m, sent, popups, written, children, say, clock: ms => { t = ms; } };
}
const flush = () => new Promise(r => setTimeout(r, 70));

test("iphone.js: starts the helper only when turned on, and asks for what's playing once connected", async () => {
  const h = harness();
  assert.strictEqual(h.children.length, 0);
  h.m.setEnabled(true);
  assert.strictEqual(h.children.length, 1);
  h.say({ t: "state", s: "connected", name: "My iPhone" });
  assert.deepStrictEqual(h.written, ["ent 00000102", "ent 0200010203", "read 0202", "read 0200", "read 0201", "read 0203", "read 0000", "read 0002"]);
  h.say({ t: "ea", q: "0202", h: Buffer.from("Song").toString("hex") });
  h.say({ t: "eu", h: hex([0, 1, 0, ...Buffer.from("1,1.0,10")]) });
  await flush();
  const v = h.sent.at(-1);
  assert.strictEqual(v.status, "connected");
  assert.strictEqual(v.name, "My iPhone");
  assert.strictEqual(v.media.title, "Song");
  assert.strictEqual(v.media.playing, true);
  assert.strictEqual(h.m.command("toggle"), true);
  assert.strictEqual(h.written.at(-1), "remote 2");
  assert.strictEqual(h.m.command("skipback"), true);
  assert.strictEqual(h.written.at(-1), "remote 10");
  assert.strictEqual(h.sent.at(-1).commands, null);          // not told yet: the tab shows skipping
  h.say({ t: "remote", h: "0001020304" });                    // an app that can't skip
  await flush();
  assert.deepStrictEqual(h.sent.at(-1).commands, ["play", "pause", "toggle", "next", "prev"]);
  assert.strictEqual(h.m.command("rm -rf"), false);         // only the known commands reach the helper
  h.m.setEnabled(false);
  assert.strictEqual(h.written.at(-1), "quit");
  assert.strictEqual(h.m.command("toggle"), false);
  await flush();
  assert.deepStrictEqual({ enabled: h.sent.at(-1).enabled, status: h.sent.at(-1).status, notes: h.sent.at(-1).notes }, { enabled: false, status: "off", notes: [] });
});

test("iphone.js: a new notification pops up; old, silent and removed ones only update the list", async () => {
  const h = harness();
  h.m.setEnabled(true);
  h.say({ t: "state", s: "connected" });
  h.say({ t: "ns", h: source(0, 5, { flags: 8 | 16 }) });                       // new, with both actions
  assert.strictEqual(h.written.at(-1), "ctrl " + p.askAttributes(5));
  h.say({ t: "ds", h: answer(5, { app: "jp.naver.line", title: "Amy", message: "hi", date: "20261210T160000", positive: "Reply", negative: "Clear" }) });
  assert.deepStrictEqual(h.popups.map(n => [n.app, n.title, n.body]), [["LINE", "Amy", "hi"]]);
  h.say({ t: "ns", h: source(0, 6, { flags: 4 }) });                            // already on the phone
  h.say({ t: "ds", h: answer(6, { title: "old", date: "20261210T100000" }) });
  h.say({ t: "ns", h: source(0, 7, { flags: 1 }) });                            // silent
  h.say({ t: "ds", h: answer(7, { title: "quiet", date: "20261210T110000" }) });
  assert.strictEqual(h.popups.length, 1);
  await flush();
  assert.deepStrictEqual(h.sent.at(-1).notes.map(n => n.uid), [5, 7, 6]);       // newest first
  assert.strictEqual(h.sent.at(-1).notes[0].positive, "Reply");
  assert.strictEqual(h.m.command("action", { uid: 5, negative: true }), true);
  assert.strictEqual(h.written.at(-1), "ctrl " + p.performAction(5, true));
  assert.strictEqual(h.m.command("action", { uid: 6 }), false);                 // no action on that one
  h.say({ t: "ns", h: source(2, 5) });                                           // cleared on the phone
  await flush();
  assert.deepStrictEqual(h.sent.at(-1).notes.map(n => n.uid), [7, 6]);
});

test("iphone.js: clearing clears the iPhone too, but never declines a call or deletes; cleared ones stay out", async () => {
  const h = harness();
  h.m.setEnabled(true);
  h.say({ t: "state", s: "connected" });
  h.say({ t: "ns", h: source(0, 1, { flags: 16 }) });
  h.say({ t: "ds", h: answer(1, { title: "a", date: "20261210T100000", negative: "清除" }) });
  h.say({ t: "ns", h: source(0, 9, { flags: 8 | 16, category: 1 }) });            // a call: its negative declines
  h.say({ t: "ds", h: answer(9, { title: "ring", date: "20261210T100100", positive: "接聽", negative: "拒接" }) });
  h.say({ t: "ns", h: source(0, 10, { flags: 16, category: 6 }) });               // an app whose negative deletes
  h.say({ t: "ds", h: answer(10, { title: "mail", date: "20261210T100200", negative: "Delete" }) });
  h.say({ t: "ns", h: source(0, 11) });                                           // no negative action at all
  h.say({ t: "ds", h: answer(11, { title: "x", date: "20261210T100300" }) });
  for (let uid = 20; uid < 20 + iphone.OLD + 1; uid++) h.say({ t: "ns", h: source(0, uid, { flags: 4 | 16 }) }); // older ones
  h.say({ t: "ns", h: source(2, 20) });                                           // already gone
  await flush();
  assert.strictEqual(h.sent.at(-1).notes.length, 4);
  h.clock(new Date(2026, 11, 10, 12).getTime());
  const before = h.written.length;
  assert.strictEqual(h.m.command("clear"), true);
  const old = Array.from({ length: iphone.OLD }, (_, i) => 21 + i);              // past the ones read, too
  assert.deepStrictEqual(h.written.slice(before), [1, ...old].map(uid => "ctrl " + p.performAction(uid, true)));
  await flush();
  assert.deepStrictEqual(h.sent.at(-1).notes, []);
  // the iPhone edits the cleared one, then a reconnect lists it again as old: it stays out
  h.say({ t: "ns", h: source(1, 1) });
  h.say({ t: "ds", h: answer(1, { title: "a2", date: "20261210T100000" }) });
  h.say({ t: "state", s: "connected" });
  h.say({ t: "ns", h: source(0, 1, { flags: 4 }) });
  h.say({ t: "ds", h: answer(1, { title: "a", date: "20261210T100000" }) });
  // a new one after the clear shows and pops up
  h.say({ t: "ns", h: source(0, 2) });
  h.say({ t: "ds", h: answer(2, { title: "b", date: "20261210T120500" }) });
  await flush();
  assert.deepStrictEqual(h.sent.at(-1).notes.map(n => n.title), ["b"]);
  assert.deepStrictEqual(h.popups.map(n => n.title), ["a", "ring", "mail", "x", "b"]);
});

test("iphone.js: reconnecting with a full notification centre asks for only the newest few", () => {
  const h = harness();
  h.m.setEnabled(true);
  h.say({ t: "state", s: "connected" });
  const before = h.written.length;
  for (let uid = 1; uid <= 40; uid++) h.say({ t: "ns", h: source(0, uid, { flags: 4 }) });
  assert.strictEqual(h.written.length - before, iphone.OLD);
});

test("iphone.js: a helper that dies is started again, slower each time; turning off stops that", async () => {
  const h = harness();
  h.m.setEnabled(true);
  h.children[0].emit("exit", 1);
  await flush();
  assert.strictEqual(h.sent.at(-1).status, "error");
  await new Promise(r => setTimeout(r, 2100));
  assert.strictEqual(h.children.length, 2);
  h.m.setEnabled(false);
  h.children[1].emit("exit", 0);
  await new Promise(r => setTimeout(r, 2100));
  assert.strictEqual(h.children.length, 2);
});
