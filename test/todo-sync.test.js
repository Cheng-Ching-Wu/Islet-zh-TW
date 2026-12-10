const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const todos = require("../src/todos");
const todoSync = require("../src/todo-sync");
const stickySync = require("../src/sticky-sync");

const item = (id, fields = {}) => ({ id, text: id, done: false, doneAt: null, due: null, at: 1, modifiedAt: 1, parent: null, order: 0, ...fields });

// ---- merging and rebuilding ----
test("to-do sync: changes to different fields on two computers both survive; the same field takes the newer", () => {
  const b = item("aaaa1", { text: "pay rent" });
  const local = { ...b, text: "pay rent today", modifiedAt: 5 };
  const remote = { ...b, done: true, doneAt: 4, due: { date: "2026-12-11", time: "" }, modifiedAt: 4 };
  const m = todoSync.mergeItem(b, local, remote);
  assert.deepEqual([m.text, m.done, m.doneAt, m.due.date, m.modifiedAt], ["pay rent today", true, 4, "2026-12-11", 5]);
  const both = todoSync.mergeItem(b, { ...b, text: "mine", modifiedAt: 9 }, { ...b, text: "theirs", modifiedAt: 7 });
  assert.equal(both.text, "mine");
});

test("to-do sync: the list is rebuilt by place, subtasks under their parent, orphans as tasks, folding kept here", () => {
  const items = {
    bbbb1: item("bbbb1", { order: 1 }), aaaa1: item("aaaa1", { order: 0 }),
    cccc1: item("cccc1", { parent: "aaaa1", order: 1 }), cccc2: item("cccc2", { parent: "aaaa1", order: 0 }),
    dddd1: item("dddd1", { parent: "gone1", order: 2 }),
  };
  const list = todoSync.build(items, [{ id: "aaaa1", collapsed: true }]);
  assert.deepEqual(list.map(t => t.id), ["aaaa1", "bbbb1", "dddd1"]);
  assert.deepEqual(list[0].children.map(c => c.id), ["cccc2", "cccc1"]);
  assert.equal(list[0].collapsed, true);
  assert.equal(list[0].parent, undefined);
});

test("to-do sync: saving stamps only the tasks whose synced fields changed, and reports deleted ones", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "islet-todos-"));
  const first = todos.saveTodos(dir, [{ id: "aaaa1", text: "a" }, { id: "bbbb1", text: "b", children: [{ id: "cccc1", text: "c" }] }], 100);
  assert.deepEqual(first.map(t => t.modifiedAt), [100, 100]);
  const second = todos.saveTodos(dir, [first[0], { ...first[1], collapsed: true, children: [{ ...first[1].children[0], text: "c2" }] }], 200);
  assert.deepEqual([second[0].modifiedAt, second[1].modifiedAt, second[1].children[0].modifiedAt], [100, 100, 200]);
  assert.deepEqual(todos.removedIds(second, [second[0]]), ["bbbb1", "cccc1"]);
});

// ---- two computers sharing one folder ----
function computer(folder) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "islet-todo-pc-"));
  let changes = 0;
  const t = todoSync.create({ dir, store: { load: () => todos.loadTodos(dir), write: list => todos.writeTodos(dir, list), changed: () => changes++ } });
  const notes = { list: () => [], apply: () => ({ ok: true }), busy: () => false };
  const s = stickySync.create({ dir, notes, extras: [t], tr: x => x });
  return {
    s, get list() { return todos.loadTodos(dir); }, get changes() { return changes; },
    // what the panel does: save the whole list (stamped), and tell sync what was deleted
    save(list) {
      const before = todos.loadTodos(dir), after = todos.saveTodos(dir, list);
      const gone = todos.removedIds(before, after);
      if (gone.length) t.deleted(gone);
      return after;
    },
    async on() { await s.setFolder(folder); s.stop(); },
  };
}
const tick = () => new Promise(r => setTimeout(r, 5));

test("to-do sync: two computers exchange tasks, subtasks, edits, completion and deletions through the folder", async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "islet-todo-drive-"));
  const a = computer(folder), b = computer(folder);
  a.save([{ id: "task1", text: "trip", children: [{ id: "sub1", text: "book hotel" }] }, { id: "task2", text: "pay rent", due: { date: "2026-12-31" } }]);
  await a.on();
  assert.ok(fs.existsSync(path.join(folder, stickySync.FOLDER, "todos", "sub1.json")));
  b.save([{ id: "task3", text: "from b" }]);
  await b.on();
  assert.deepEqual(b.list.map(t => t.id).sort(), ["task1", "task2", "task3"]);
  assert.equal(b.list.find(t => t.id === "task1").children[0].text, "book hotel");
  assert.equal(b.list.find(t => t.id === "task2").due.date, "2026-12-31");
  assert.ok(b.changes > 0);
  await a.s.run();
  assert.ok(a.list.some(t => t.id === "task3"));

  // A finishes a task while B renames it and adds a subtask: all of it survives on both
  await tick();
  a.save(a.list.map(t => t.id === "task2" ? { ...t, done: true, doneAt: 500 } : t));
  await tick();
  b.save(b.list.map(t => t.id === "task2" ? { ...t, text: "pay rent (Dec)" } : t.id === "task1" ? { ...t, children: [...t.children, { id: "sub2", text: "pack" }] } : t));
  await a.s.run(); await b.s.run(); await a.s.run();
  for (const pc of [a, b]) {
    const rent = pc.list.find(t => t.id === "task2"), trip = pc.list.find(t => t.id === "task1");
    assert.deepEqual([rent.text, rent.done, rent.doneAt], ["pay rent (Dec)", true, 500]);
    assert.deepEqual(trip.children.map(c => c.id), ["sub1", "sub2"]);
  }

  // a deletion on B reaches A, subtasks included, and leaves tombstones
  await tick();
  b.save(b.list.filter(t => t.id !== "task1"));
  await b.s.run(); await a.s.run();
  assert.ok(!a.list.some(t => t.id === "task1"));
  assert.ok(fs.existsSync(path.join(folder, stickySync.FOLDER, "todos-deleted", "sub1.json")));
  assert.ok(!fs.existsSync(path.join(folder, stickySync.FOLDER, "todos", "task1.json")));

  // undo on B (the task comes back with the same id) brings it back on A too
  await tick();
  b.save([...b.list, { id: "task1", text: "trip" }]);
  await b.s.run(); await a.s.run();
  assert.ok(a.list.some(t => t.id === "task1"));
  assert.ok(!fs.existsSync(path.join(folder, stickySync.FOLDER, "todos-deleted", "task1.json")));
});

test("to-do sync: a list changed here during the run is left alone and merged on the next run", async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "islet-todo-drive-"));
  const a = computer(folder), dir = fs.mkdtempSync(path.join(os.tmpdir(), "islet-todo-pc-"));
  a.save([{ id: "task1", text: "one" }]);
  await a.on();
  let loads = 0;
  const store = {
    load: () => { loads++; if (loads === 2) todos.saveTodos(dir, [{ id: "mine1", text: "typed meanwhile" }]); return todos.loadTodos(dir); },
    write: list => todos.writeTodos(dir, list), changed: () => {},
  };
  const t = todoSync.create({ dir, store });
  const first = await t.runOnce(folder);
  assert.equal(first.again, true);
  assert.deepEqual(todos.loadTodos(dir).map(x => x.id), ["mine1"]);
  await t.runOnce(folder);
  assert.deepEqual(todos.loadTodos(dir).map(x => x.id).sort(), ["mine1", "task1"]);
});
