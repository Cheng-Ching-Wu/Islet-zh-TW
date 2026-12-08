const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { loadNotes, saveNotes, MAX } = require("../src/notes");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "islet-notes-"));

test("missing file loads as empty", () => {
  assert.strictEqual(loadNotes(tmp()), "");
});

test("saved text round-trips, including unicode and newlines", () => {
  const d = tmp();
  saveNotes(d, "buy milk\n✓ call mum");
  assert.strictEqual(loadNotes(d), "buy milk\n✓ call mum");
});

test("text is clamped and non-strings are stored as empty", () => {
  const d = tmp();
  assert.strictEqual(saveNotes(d, "x".repeat(MAX + 50)).length, MAX);
  assert.strictEqual(saveNotes(d, 42), "");
  assert.strictEqual(loadNotes(d), "");
});

test("a write failure throws and keeps the stored text", () => {
  const d = tmp();
  saveNotes(d, "kept");
  fs.mkdirSync(path.join(d, "notes.txt.tmp"));
  assert.throws(() => saveNotes(d, "lost?"));
  assert.strictEqual(loadNotes(d), "kept");
  fs.rmdirSync(path.join(d, "notes.txt.tmp"));
  saveNotes(d, "retried");
  assert.strictEqual(loadNotes(d), "retried");
});

test("a folder that doesn't exist throws instead of pretending to save", () => {
  assert.throws(() => saveNotes(path.join(tmp(), "no", "such", "dir"), "hi"));
});

// zh-TW fork: Notes became sticky notes; the same promise holds for the picked note (#320)
test("Notes sends the latest input immediately and flushes an unfinished save synchronously on close (#320)", async () => {
  const vm = require("vm"), source = fs.readFileSync(path.join(__dirname, "../renderer/notch.js"), "utf8"), listeners = {}, sent = [];
  const el = () => ({ style: {}, dataset: {}, value: "", setAttribute() {}, append() {}, replaceChildren() {}, focus() {} });
  const nodes = {}, $ = id => (nodes[id] ||= el());
  let answer = { ok: true };
  const bridge = {
    onStickies: fn => { bridge.push = fn; },
    stickyUpdate: (id, patch) => { sent.push([id, patch.text]); return answer === "never" ? new Promise(() => {}) : Promise.resolve(answer); },
    stickyFlush: (id, text) => { sent.push(["flush:" + id, text]); return { ok: true }; },
  };
  const context = { $, tr: s => s, document: { activeElement: null, createElement: el }, setTimeout() {}, window: { addEventListener: (n, fn) => { listeners[n] = fn; }, bridge } };
  const a = source.indexOf("// ---- notes:"), b = source.indexOf("window.bridge.onShelf", a);
  vm.runInNewContext(source.slice(a, b), context);
  bridge.push([{ id: "note01", text: "old", color: "yellow", onDesktop: false }]);
  assert.strictEqual(nodes.notesText.value, "old");
  nodes.notesText.value = "latest";
  await nodes.notesText.oninput();
  listeners.beforeunload({});
  assert.deepStrictEqual(sent, [["note01", "latest"]], "a finished save needs no flush");
  answer = "never";
  nodes.notesText.value = "later";
  nodes.notesText.oninput();
  listeners.beforeunload({});
  assert.deepStrictEqual(sent.slice(1), [["note01", "later"], ["flush:note01", "later"]]);
});

// ---- zh-TW fork: sticky notes and the to-do list (src/stickies.js, src/todos.js) ----
const stickies = require("../src/stickies");
const todos = require("../src/todos");

test("sticky notes: the old notes.txt becomes the first note, once", () => {
  const d = tmp();
  const old = "buy milk\ncall mum";
  saveNotes(d, old);
  const first = stickies.loadStickies(d);
  assert.strictEqual(first.migrated, true);
  assert.strictEqual(first.list.length, 1);
  assert.strictEqual(first.list[0].text, old);
  stickies.saveStickies(d, first.list);
  const again = stickies.loadStickies(d);
  assert.strictEqual(again.migrated, false);
  assert.deepStrictEqual(again.list, first.list);
  assert.strictEqual(loadNotes(d), old, "notes.txt itself is left alone");
});
test("sticky notes: no notes.txt starts with no notes", () => {
  assert.deepStrictEqual(stickies.loadStickies(tmp()).list, []);
});
test("sticky notes: a broken file is kept aside instead of being overwritten", () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, "stickies.json"), "{ not json");
  const r = stickies.loadStickies(d);
  assert.deepStrictEqual(r.list, []);
  assert.ok(r.error);
  assert.ok(fs.readdirSync(d).some(f => /^stickies\.broken-\d+\.json$/.test(f)));
});
test("sticky notes: cleaning keeps known colours, sane sizes and unique ids", () => {
  const [a, b] = stickies.cleanList([
    { id: "abcd1234", text: "x", color: "teal", bounds: { x: 10, y: 20, width: 50, height: 99999 }, onTop: false },
    { id: "abcd1234", text: "dup" }, { id: "efgh5678", text: 7, collapsed: true },
  ]);
  assert.deepStrictEqual([a.color, a.bounds, a.onTop, a.onDesktop], ["yellow", { x: 10, y: 20, width: 180, height: 1200 }, false, false]);
  assert.deepStrictEqual([b.id, b.text, b.collapsed, b.onTop, b.bounds], ["efgh5678", "", true, true, null]);
});
test("sticky notes: a new note takes the next colour, and the title is the first line", () => {
  const n = stickies.create([{ color: "yellow" }], "\n  first line\nsecond");
  assert.strictEqual(n.color, "green");
  assert.strictEqual(stickies.title(n), "first line");
});
test("to-do: items are trimmed, emptied ones dropped, repeats removed, and the list round-trips", () => {
  const d = tmp();
  const out = todos.saveTodos(d, [{ id: "aaaa1111", text: "  write   report ", done: false }, { text: "   " }, { id: "aaaa1111", text: "again" }, { id: "bbbb2222", text: "done one", done: true }]);
  assert.deepStrictEqual(out.map(t => [t.id, t.text, t.done]), [["aaaa1111", "write report", false], ["bbbb2222", "done one", true]]);
  assert.deepStrictEqual(todos.loadTodos(d), out);
  assert.deepStrictEqual(todos.loadTodos(tmp()), []);
});
test("to-do: text and length are capped", () => {
  const many = Array.from({ length: todos.MAX + 5 }, (_, i) => ({ text: "t" + i + "x".repeat(300) }));
  const out = todos.cleanList(many);
  assert.strictEqual(out.length, todos.MAX);
  assert.strictEqual(out[0].text.length, todos.TEXT_MAX);
});
