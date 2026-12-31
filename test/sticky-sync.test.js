const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const stickies = require("../src/stickies");
const sync = require("../src/sticky-sync");

const note = (id, fields = {}) => stickies.clean({ id, title: "", text: "", color: "yellow", at: 1, modifiedAt: 1, ...fields });
const base = n => ({ id: n.id, title: n.title, text: n.text, tags: n.tags, color: n.color, at: n.at, modifiedAt: n.modifiedAt });

// ---- merging one note ----
test("sticky sync: changes to different fields on two computers both survive", () => {
  const b = base(note("aaaa1", { title: "T", text: "body", modifiedAt: 1 }));
  const local = { ...b, title: "New title", modifiedAt: 5 };
  const remote = { ...b, color: "blue", modifiedAt: 3 };
  const { note: m, conflict } = sync.mergeNote(b, local, remote);
  assert.equal(m.title, "New title");
  assert.equal(m.color, "blue");
  assert.equal(m.modifiedAt, 5);
  assert.equal(conflict, null);
});

test("sticky sync: the same text changed on both computers keeps the newer and returns the other as a conflict", () => {
  const b = base(note("aaaa1", { text: "v1" }));
  const { note: m, conflict } = sync.mergeNote(b, { ...b, text: "mine", modifiedAt: 9 }, { ...b, text: "theirs", modifiedAt: 4 });
  assert.equal(m.text, "mine");
  assert.equal(conflict.text, "theirs");
});

test("sticky sync: tags merge as sets, a tag removed on one side stays removed", () => {
  assert.deepEqual(sync.mergeTags(["a", "b"], ["a", "b", "c"], ["a"]).sort(), ["a", "c"]);
  assert.deepEqual(sync.mergeTags(null, ["x"], ["y"]).sort(), ["x", "y"]);
});

// ---- a whole run ----
const run = over => sync.plan({ local: [], remote: {}, base: {}, localDeleted: {}, remoteDeleted: {}, now: 1000, ...over });

test("sticky sync: a first sync uploads local notes and downloads remote ones, nothing is deleted", () => {
  const p = run({ local: [note("loc01", { text: "here" })], remote: { rem01: base(note("rem01", { text: "there" })) } });
  assert.deepEqual(p.local.map(n => n.id).sort(), ["loc01", "rem01"]);
  assert.deepEqual(p.writes.map(n => n.id), ["loc01"]);
  assert.equal(p.local.find(n => n.id === "rem01").onDesktop, false);
  assert.deepEqual(p.report, { uploaded: 1, downloaded: 1, deleted: 0, conflicts: 0 });
});

test("sticky sync: per-computer fields (desktop, position) are not touched by a remote edit", () => {
  const mine = note("aaaa1", { text: "old", onDesktop: true, bounds: { x: 5, y: 6, width: 300, height: 200 } });
  const b = base(mine);
  const p = run({ local: [mine], base: { aaaa1: b }, remote: { aaaa1: { ...b, text: "new", modifiedAt: 7 } } });
  const out = p.local[0];
  assert.equal(out.text, "new");
  assert.equal(out.onDesktop, true);
  assert.deepEqual(out.bounds, mine.bounds);
  assert.equal(p.writes.length, 0);
});

test("sticky sync: the place in the list follows the last drag, apart from edits and deletions", () => {
  const n = note("aaaa1", { text: "v1", order: 1000 }), b = { ...base(n), order: 1000, orderAt: 0 };
  // dragged here, edited there: both survive, and the drag doesn't make this side's text newer
  let p = run({ local: [{ ...n, order: 5000, orderAt: 50 }], base: { aaaa1: b }, remote: { aaaa1: { ...b, text: "v2", modifiedAt: 7 } } });
  assert.deepEqual([p.local[0].text, p.local[0].order, p.writes[0].order, p.report.conflicts], ["v2", 5000, 5000, 0]);
  // dragged on both: the later one
  p = run({ local: [{ ...n, order: 5000, orderAt: 50 }], base: { aaaa1: b }, remote: { aaaa1: { ...b, order: 9000, orderAt: 60 } } });
  assert.deepEqual([p.local[0].order, p.writes.length], [9000, 0]);
  // never dragged: every computer takes the folder's
  p = run({ local: [n], base: {}, remote: { aaaa1: { ...b, order: 3000 } } });
  assert.deepEqual([p.local[0].order, p.writes.length], [3000, 0]);
  // a file from an older Islet has no place: this one's is kept and written
  p = run({ local: [n], base: { aaaa1: b }, remote: { aaaa1: base(n) } });
  assert.deepEqual([p.local[0].order, p.writes[0].order], [1000, 1000]);
  // dragging a note deleted elsewhere doesn't bring it back
  p = run({ local: [{ ...n, order: 5000, orderAt: 50 }], base: { aaaa1: b }, remote: {}, remoteDeleted: { aaaa1: 20 } });
  assert.equal(p.local.length, 0);
});

test("sticky sync: a deletion wins over older edits and is passed on as a tombstone", () => {
  const n = note("aaaa1", { text: "x", modifiedAt: 10 });
  const p = run({ local: [n], base: { aaaa1: base(n) }, remote: { aaaa1: base(n) }, remoteDeleted: { aaaa1: 20 } });
  assert.equal(p.local.length, 0);
  assert.deepEqual(p.removes, ["aaaa1"]);
  const q = run({ local: [], base: { aaaa1: base(n) }, remote: { aaaa1: base(n) }, localDeleted: { aaaa1: 20 } });
  assert.deepEqual(q.removes, ["aaaa1"]);
  assert.deepEqual(q.tombstones, { aaaa1: 20 });
});

test("sticky sync: an edit made after the deletion brings the note back", () => {
  const n = note("aaaa1", { text: "edited later", modifiedAt: 30 });
  const p = run({ local: [], base: { aaaa1: base(n) }, remote: { aaaa1: base(n) }, localDeleted: { aaaa1: 20 } });
  assert.equal(p.local[0].text, "edited later");
  assert.deepEqual(p.dropTombstones, ["aaaa1"]);
});

test("sticky sync: a note being edited is left alone until the next run", () => {
  const n = note("aaaa1", { text: "typing" });
  const p = run({ local: [n], remote: { aaaa1: { ...base(n), text: "remote", modifiedAt: 50 } }, busy: id => id === "aaaa1" });
  assert.equal(p.local[0].text, "typing");
  assert.equal(p.writes.length, 0);
});

// ---- two computers sharing one folder ----
function computer(folder) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "islet-sync-pc-"));
  let list = [];
  const notes = {
    list: () => list,
    apply(next, copies = []) {
      list = stickies.cleanList([...next, ...copies.map(c => ({ ...stickies.create(next, c.text), title: c.title, tags: c.tags, color: c.color }))]);
      return { ok: true };
    },
    busy: () => false,
  };
  const s = sync.create({ dir, notes, tr: t => t });
  return {
    s, dir, get list() { return list; }, set list(v) { list = stickies.cleanList(v); },
    edit(id, patch) { list = list.map(n => n.id === id ? stickies.clean({ ...n, ...patch, modifiedAt: Date.now() }) : n); s.changed(); },
    remove(id) { list = list.filter(n => n.id !== id); s.deleted(id); },
    async on() { await s.setFolder(folder); s.stop(); },
  };
}

test("sticky sync: two computers exchange new notes, edits, conflicts and deletions through the folder", async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "islet-sync-drive-"));
  const a = computer(folder), b = computer(folder);
  a.list = [note("note1", { title: "Shopping", text: "milk", modifiedAt: Date.now() })];
  await a.on();
  assert.ok(fs.existsSync(path.join(folder, sync.FOLDER, "notes", "note1.json")));
  await b.on();
  assert.equal(b.list[0].text, "milk");

  // edits on both sides to the same text: the newer wins, the other becomes a conflicted copy on both computers
  a.edit("note1", { text: "milk, eggs" });
  await new Promise(r => setTimeout(r, 5));
  b.edit("note1", { text: "milk, bread" });
  await a.s.run(); await b.s.run(); await a.s.run();
  for (const pc of [a, b]) {
    assert.equal(pc.list.find(n => n.id === "note1").text, "milk, bread");
    assert.ok(pc.list.some(n => n.text === "milk, eggs" && n.title.includes("Conflicted copy")));
  }

  // a deletion on one computer reaches the other
  b.remove("note1");
  await b.s.run(); await a.s.run();
  assert.ok(!a.list.some(n => n.id === "note1"));
  assert.ok(fs.existsSync(path.join(folder, sync.FOLDER, "deleted", "note1.json")));
  assert.ok(!fs.existsSync(path.join(folder, sync.FOLDER, "notes", "note1.json")));
});

test("sticky sync: a drive's conflict copy of a note file is merged in and removed", async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "islet-sync-drive-"));
  const a = computer(folder);
  a.list = [note("note2", { title: "Plan", text: "v1", modifiedAt: 1 })];
  await a.on();
  const notesDir = path.join(folder, sync.FOLDER, "notes");
  const copy = JSON.parse(fs.readFileSync(path.join(notesDir, "note2.json"), "utf8"));
  fs.writeFileSync(path.join(notesDir, "note2 (1).json"), JSON.stringify({ ...copy, color: "green", modifiedAt: 99 }));
  await a.s.run();
  assert.equal(a.list[0].color, "green");
  assert.deepEqual(fs.readdirSync(notesDir), ["note2.json"]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(notesDir, "note2.json"), "utf8")).color, "green");
});

test("sticky sync: a folder that was synced and is now gone pauses sync instead of starting over", async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "islet-sync-drive-"));
  const a = computer(folder);
  a.list = [note("note3", { text: "keep" })];
  await a.on();
  fs.rmSync(path.join(folder, sync.FOLDER), { recursive: true });
  const s = await a.s.run();
  assert.equal(s.folderMissing, true);
  assert.equal(a.list.length, 1);
  assert.ok(!fs.existsSync(path.join(folder, sync.FOLDER)));
  const again = await a.s.recreate();
  assert.equal(again.folderMissing, false);
  assert.ok(fs.existsSync(path.join(folder, sync.FOLDER, "notes", "note3.json")));
});
