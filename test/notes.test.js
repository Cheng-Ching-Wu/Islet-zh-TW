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

// zh-TW fork: the Notes panel only lists the sticky notes; they are written on the desktop (#320 no longer applies:
// the panel does not edit note content. A desktop note flushes its unfinished edit in renderer/sticky.js.
test("the Notes panel lists notes by title and brings one forward on the desktop; New note opens one there", async () => {
  const vm = require("vm"), source = fs.readFileSync(path.join(__dirname, "../renderer/notes-panel.js"), "utf8"), calls = [];
  const box = { left: 0, top: 0, right: 500, bottom: 300 };
  const el = () => ({ style: {}, dataset: {}, children: [], hidden: true, textContent: "", className: "", value: "", classList: { add() {}, remove() {}, toggle() {} }, offsetParent: { getBoundingClientRect: () => box }, getBoundingClientRect: () => box, querySelector() { return this.span ||= el(); }, addEventListener() {}, focus() {}, contains: () => false, setAttribute() {}, append(...c) { this.children.push(...c); }, replaceChildren(...c) { this.children = c; } });
  const nodes = {}, $ = id => (nodes[id] ||= el());
  const bridge = {
    onStickies: fn => { bridge.push = fn; },
    stickyShow: async id => { calls.push(["show", id]); return { ok: true }; },
    stickyDelete: async id => { calls.push(["delete", id]); return { ok: true }; },
    stickyNew: async () => { calls.push(["new"]); return { ok: false, error: "disk full" }; },
  };
  const I18N = { locale: () => "en", tr: (s, v) => v ? s.replace(/\{(\w+)\}/g, (_, k) => v[k]) : s };
  const context = { setTimeout: () => 1, clearTimeout() {}, document: { createElement: el, getElementById: $, addEventListener() {} }, window: { addEventListener() {}, bridge, I18N, NoteTags: require("../src/note-tags") } };
  vm.runInNewContext(source, context);
  bridge.push([
    { id: "note01", title: "Groceries", text: "milk", color: "blue", onDesktop: true },
    { id: "note02", title: "", text: "## **Plan** for Friday\nmore", color: "pink", tags: ["Work"], onDesktop: false },
  ]);
  const rows = nodes.stickyList.children.map(li => li.children[0]);
  assert.deepStrictEqual(rows.map(r => r.children[1].textContent), ["Groceries", "Plan for Friday"]);
  assert.deepStrictEqual(rows.map(r => r.children[2].textContent), ["on desktop", "put away"]);
  await rows[1].onclick();
  assert.deepStrictEqual(calls, [["show", "note02"]]);
  // right-click: Delete asks for a second click
  nodes.stickyList.children[1].oncontextmenu({ preventDefault() {}, clientX: 20, clientY: 20 });
  assert.strictEqual(nodes.stickyMenu.hidden, false);
  await nodes.stickyDelete.onclick();
  assert.strictEqual(calls.length, 1, "the first click deletes nothing");
  await nodes.stickyDelete.onclick();
  assert.deepStrictEqual(calls.at(-1), ["delete", "note02"]);
  assert.strictEqual(nodes.stickyMenu.hidden, true);
  nodes.stickySearch.value = "#work friday";
  nodes.stickySearch.oninput();
  assert.strictEqual(nodes.stickyList.children[0].children[0].children[1].textContent, "Plan for Friday");
  assert.strictEqual(nodes.stickyList.children.length, 1);
  await nodes.stickyNew.onclick();
  assert.deepStrictEqual(calls.at(-1), ["new"]);
  assert.strictEqual(nodes.notesErr.hidden, false, "a note that couldn't be made says so");
  assert.match(nodes.notesErr.textContent, /disk full/);
  bridge.push([]);
  assert.strictEqual(nodes.stickyList.children[0].className, "tempty");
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
  assert.strictEqual(n.color, "blue");
  assert.strictEqual(stickies.title(n), "first line");
});
test("sticky notes: dragging moves one note, and the order survives saving", () => {
  const ids = list => list.map(s => s.id[0]).join("");
  let list = stickies.cleanList(["aaaa", "bbbb", "cccc", "dddd"].map(id => ({ id }))); // from before notes had places
  assert.strictEqual(ids(list), "abcd");
  const moved = stickies.move(list, "aaaa", "cccc", 5);
  assert.strictEqual(ids(moved), "bcad");
  assert.deepStrictEqual(moved.filter(s => s.orderAt).map(s => s.id), ["aaaa"], "only the dragged note changes");
  assert.strictEqual(moved.find(s => s.id === "aaaa").modifiedAt, list[0].modifiedAt, "moving is not an edit");
  assert.strictEqual(ids(stickies.cleanList([...moved].reverse())), "bcad");
  assert.strictEqual(ids(stickies.move(list, "dddd", "aaaa")), "dabc");
  assert.strictEqual(ids(stickies.move(list, "aaaa", "dddd")), "bcda");
  assert.strictEqual(stickies.move(list, "aaaa", "gone"), list);
  assert.strictEqual(ids(stickies.cleanList([...moved, stickies.create(moved)])).slice(0, 4), "bcad", "a new note goes last");
  // always between the same two neighbours: numbered again when there is no room left
  for (let i = 0; i < 200; i++) {
    const want = [...list], [x] = want.splice(3, 1);
    want.splice(1, 0, x);
    list = stickies.cleanList(stickies.move(list, list[3].id, list[1].id, i));
    assert.strictEqual(ids(list), ids(want));
  }
});
test("sticky notes: a title stays on one line, is capped, and names the note when set", () => {
  const n = stickies.clean({ id: "abcd1234", title: "Groceries\r\nfor Friday" + "x".repeat(200), text: "milk" });
  assert.ok(!/[\r\n]/.test(n.title));
  assert.strictEqual(n.title.length, stickies.TITLE_MAX);
  assert.strictEqual(stickies.title({ title: "  Plan ", text: "first" }), "Plan");
  assert.strictEqual(stickies.clean({ id: "abcd1234", text: "old note" }).title, "", "notes from before titles get an empty one");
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

test("to-do: legacy rows keep their order and new deadlines and one-level children survive a reload", () => {
  const directory = tmp();
  fs.writeFileSync(path.join(directory, "todos.json"), JSON.stringify([{ id: "aaaa1111", text: "legacy", done: true, at: 10 }]));
  const [legacy] = todos.loadTodos(directory);
  assert.deepStrictEqual(legacy, { id: "aaaa1111", text: "legacy", done: true, at: 10, due: null, doneAt: null, modifiedAt: 10, children: [], collapsed: false });
  const after = todos.saveTodos(directory, [legacy, {
    id: "bbbb2222", text: "parent", due: { date: "2028-02-29", time: "16:30" }, collapsed: true,
    children: [
      { id: "cccc3333", text: "child", due: { date: "2028-03-01" }, children: [{ text: "too deep" }] },
      { id: "cccc3333", text: "duplicate" },
    ],
  }]);
  assert.deepStrictEqual(todos.loadTodos(directory), after);
  assert.deepStrictEqual(after[1].due, { date: "2028-02-29", time: "16:30" });
  assert.strictEqual(after[1].collapsed, true);
  assert.strictEqual(after[1].children.length, 1);
  assert.deepStrictEqual(after[1].children[0].due, { date: "2028-03-01", time: "" });
  assert.strictEqual(after[1].children[0].children, undefined);
});

test("to-do: date-only deadlines stay current through the day and optional times mark overdue", () => {
  const { deadline, deadlineState } = require("../src/todo-model");
  const now = new Date(2026, 11, 9, 17, 1);
  assert.strictEqual(deadline({ date: "2026-02-29" }), null);
  assert.deepStrictEqual(deadline({ date: "2026-12-09", time: "25:00" }), { date: "2026-12-09", time: "" });
  assert.strictEqual(deadlineState({ date: "2026-12-09", time: "" }, now), "today");
  assert.strictEqual(deadlineState({ date: "2026-12-09", time: "17:00" }, now), "overdue");
  assert.strictEqual(deadlineState({ date: "2026-12-08", time: "" }, now), "overdue");
});

test("to-do: completing a parent completes its children and reopening a child reopens its parent", () => {
  const { setDone } = require("../src/todo-model");
  const parent = { done: false, children: [{ id: "a", done: true }, { id: "b", done: false }] };
  const completed = setDone(parent, null, true);
  assert.deepStrictEqual(completed.children.map(child => child.done), [true, true]);
  assert.strictEqual(completed.done, true);
  const reopened = setDone(completed, "b", false);
  assert.deepStrictEqual(reopened.children.map(child => child.done), [true, false]);
  assert.strictEqual(reopened.done, false);
  assert.strictEqual(setDone(reopened, "b", true).done, false);
});

test("to-do: reminders come 15 minutes before a timed deadline, at 09:00 for a date, once, and not for old or done tasks", () => {
  const { dueReminders, reminderKey } = require("../src/todo-model");
  const timed = { id: "a", done: false, due: { date: "2026-12-10", time: "15:00" } };
  const dated = { id: "b", done: false, due: { date: "2026-12-10", time: "" } };
  const old = { id: "c", done: false, due: { date: "2026-12-01", time: "" } };
  const child = { id: "d", done: false, due: { date: "2026-12-10", time: "09:30" } };
  const list = [timed, dated, old, { id: "e", done: false, children: [child, { ...child, id: "f", done: true }] }];
  const ids = (now, sent = new Set()) => dueReminders(list, new Date(...now).getTime(), sent).map(task => task.id);
  assert.deepStrictEqual(ids([2026, 11, 10, 8, 59]), []);
  assert.deepStrictEqual(ids([2026, 11, 10, 9, 15]), ["b", "d"]);
  assert.deepStrictEqual(ids([2026, 11, 10, 14, 45]), ["a", "b", "d"]);
  assert.deepStrictEqual(ids([2026, 11, 10, 14, 45], new Set([reminderKey(timed), reminderKey(dated)])), ["d"]);
  assert.deepStrictEqual(ids([2026, 11, 12, 12, 0]), []);
  // settings: reminded at the deadline itself, and date-only ones at 18:00
  const custom = now => dueReminders(list, new Date(...now).getTime(), new Set(), { lead: 0, time: "18:00" }).map(task => task.id);
  assert.deepStrictEqual(custom([2026, 11, 10, 14, 45]), ["d"]);
  assert.deepStrictEqual(custom([2026, 11, 10, 15, 0]), ["a", "d"]);
  assert.deepStrictEqual(custom([2026, 11, 10, 18, 0]), ["a", "b", "d"]);
  const { checkConfig } = require("../src/config-check");
  const { config, invalid } = checkConfig({ todoRemindMinutes: -5, todoRemindTime: "9:00", todoReminders: "yes" }, { todoRemindMinutes: 15, todoRemindTime: "09:00", todoReminders: true });
  assert.deepStrictEqual([config.todoRemindMinutes, config.todoRemindTime, config.todoReminders], [15, "09:00", true]);
  assert.strictEqual(invalid.length, 3);
});

test("to-do: quick add takes a written date or time as the deadline and leaves the rest as the task", () => {
  const { parseQuickAdd } = require("../src/todo-model");
  const now = new Date(2026, 11, 10, 14, 0); // Thursday 2026-12-10 14:00
  const p = text => { const r = parseQuickAdd(text, now); return [r.text, r.due && r.due.date, r.due && r.due.time]; };
  assert.deepStrictEqual(p("繳電費 明天 15:00"), ["繳電費", "2026-12-11", "15:00"]);
  assert.deepStrictEqual(p("明天下午三點開會"), ["開會", "2026-12-11", "15:00"]);
  assert.deepStrictEqual(p("晚上8點半 打電話給媽媽"), ["打電話給媽媽", "2026-12-10", "20:30"]);
  assert.deepStrictEqual(p("交報告 週五"), ["交報告", "2026-12-11", ""]);
  assert.deepStrictEqual(p("週一 開會"), ["開會", "2026-12-14", ""]);
  assert.deepStrictEqual(p("下週四 健檢"), ["健檢", "2026-12-17", ""]);
  assert.deepStrictEqual(p("12/24 聚餐"), ["聚餐", "2026-12-24", ""]);
  assert.deepStrictEqual(p("1月5日 年假"), ["年假", "2027-01-05", ""]);
  assert.deepStrictEqual(p("2027-02-01 續約"), ["續約", "2027-02-01", ""]);
  assert.deepStrictEqual(p("倒垃圾 9:00"), ["倒垃圾", "2026-12-11", "09:00"]); // already past today: tomorrow
  assert.deepStrictEqual(p("中午1點 午餐會"), ["午餐會", "2026-12-11", "13:00"]);
  assert.deepStrictEqual(p("後天上午10點 看牙"), ["看牙", "2026-12-12", "10:00"]);
  assert.deepStrictEqual(p("call mom tomorrow 3pm"), ["call mom", "2026-12-11", "15:00"]);
  assert.deepStrictEqual(p("pay rent next monday"), ["pay rent", "2026-12-14", ""]);
  // left alone: no date or time, a bare number before 點 inside a word, a deadline with nothing else
  assert.deepStrictEqual(p("買3點心"), ["買3點心", null, null]);
  assert.deepStrictEqual(p("買牛奶"), ["買牛奶", null, null]);
  assert.deepStrictEqual(p("明天"), ["明天", null, null]);
  assert.deepStrictEqual(p("2/30 不存在"), ["2/30 不存在", null, null]);
});

test("to-do: checking a task off records when, reopening clears it, and an earlier time is kept", () => {
  const { setDone } = require("../src/todo-model");
  const { clean } = require("../src/todos");
  const parent = { done: false, children: [{ id: "a", done: true, doneAt: 100 }, { id: "b", done: false }] };
  const completed = setDone(parent, null, true, 500);
  assert.strictEqual(completed.doneAt, 500);
  assert.deepStrictEqual(completed.children.map(child => child.doneAt), [100, 500]);
  const reopened = setDone(completed, "b", false, 600);
  assert.strictEqual(reopened.doneAt, null);
  assert.deepStrictEqual(reopened.children.map(child => child.doneAt), [100, null]);
  assert.strictEqual(clean({ text: "x", done: true, doneAt: 700 }).doneAt, 700);
  assert.strictEqual(clean({ text: "x", done: false, doneAt: 700 }).doneAt, null);
  assert.strictEqual(clean({ text: "x", done: true }).doneAt, null);
});

test("stickies: normalized tags persist and #tag queries combine with the selected tag and note text", () => {
  const { normalizeTag, parseQuery, matches } = require("../src/note-tags");
  const note = stickies.clean({ title: "議程", text: "下週交付", tags: [" #Work ", "work", "#會議", " Team   One ", "##"] });
  assert.deepStrictEqual(note.tags, ["Work", "會議", "Team One"]);
  assert.strictEqual([...normalizeTag("📝".repeat(31))].length, 30);
  assert.strictEqual(matches(note, parseQuery("#WORK 交付"), "team one"), true);
  assert.strictEqual(matches(note, parseQuery("#會議 今天")), false);
  assert.strictEqual(matches(note, parseQuery("#wor")), false);
  const directory = tmp();
  assert.deepStrictEqual(stickies.saveStickies(directory, [note]), stickies.loadStickies(directory).list);
});

test("sticky snapping: a drag aligns to the work area and nearby notes with a gap, or bypasses snapping", () => {
  const { arrangeBounds } = require("../src/sticky-snap");
  const start = { x: 80, y: 100, width: 200, height: 160 };
  const work = { x: -1000, y: 0, width: 2000, height: 800 };
  assert.deepStrictEqual(arrangeBounds(start, { x: -1075, y: 538 }, "move", { work }), { x: -1000, y: 640, width: 200, height: 160 });
  assert.strictEqual(arrangeBounds(start, { x: -1075, y: 538 }, "move", { work, snap: false }).x, -995);
  const peer = { x: 310, y: 100, width: 200, height: 160 };
  assert.strictEqual(arrangeBounds(start, { x: 25, y: 0 }, "move", { work, others: [peer] }).x, 102);
  assert.strictEqual(arrangeBounds(start, { x: 25, y: 500 }, "move", { work, others: [peer] }).x, 105);
});

test("sticky snapping: resizing changes only the dragged edges and respects minimum sizes", () => {
  const { arrangeBounds } = require("../src/sticky-snap");
  const start = { x: 90, y: 90, width: 200, height: 150 };
  const work = { x: 0, y: 0, width: 530, height: 420 };
  assert.deepStrictEqual(arrangeBounds(start, { x: 237, y: 175 }, "se", { work }), { x: 90, y: 90, width: 440, height: 330 });
  assert.deepStrictEqual(arrangeBounds(start, { x: 201, y: 119 }, "nw", { work }), { x: 110, y: 144, width: 180, height: 96 });
});

// ---- zh-TW fork: sticky notes are Markdown (src/markdown-text.js, renderer/vendor/sticky-editor.js) ----
const md = require("../src/markdown-text");
test("sticky notes: Markdown reads as plain text for titles and search", () => {
  assert.strictEqual(md.plainText("# Plan\n- [ ] **buy** milk\n> quoted `code`\n1. one"), "Plan\nbuy milk\nquoted code\none");
  assert.strictEqual(md.firstLine("\n\n## Groceries\nmilk"), "Groceries");
  assert.strictEqual(stickies.title({ title: "", text: "- [x] ==done== thing" }), "done thing");
});
test("sticky notes: a table reads as its cells' text", () => {
  const table = "| **Item** | Qty |\n| --- | :-: |\n| a \\| b<br>c | 2 |\n\nafter | that";
  assert.strictEqual(md.plainText(table), "Item Qty\na | b c 2\n\nafter | that");
  assert.strictEqual(md.firstLine(table), "Item Qty");
  assert.ok(md.hasTable(table));
  for (const text of ["a | b", "a | b\n---", "title\n---\nx", ""]) assert.ok(!md.hasTable(text), text);
  assert.strictEqual(md.isLossyLoad(table, "Item\n\nQty\n\na | b\nc\n\n2\n\nafter | that"), false);
});
test("sticky notes: table rows and columns move, the header row stays, merged cells are split", () => {
  const { getSchema } = require("@tiptap/core");
  const { EditorState, TextSelection } = require("@tiptap/pm/state");
  const { extensions, moveLine, tidy } = require("../scripts/sticky-table");
  const schema = getSchema([require("@tiptap/starter-kit").default, ...extensions({})]);
  const cell = (text, type = "tableCell", attrs = {}) => ({ type, attrs, content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
  const table = (...rows) => ({ type: "table", content: rows.map((cells, r) => ({ type: "tableRow", content: cells.map(c => typeof c === "string" ? cell(c, r ? "tableCell" : "tableHeader") : c) })) });
  const texts = node => { const out = []; node.forEach(row => { const r = []; row.forEach(c => r.push(c.textContent)); out.push(r.join("")); }); return out; };
  const doc = schema.nodeFromJSON({ type: "doc", content: [table(["a", "b", "c"], ["1", "2", "3"], ["4", "5", "6"])] });
  let caret = 0;
  doc.descendants((n, pos) => { if (n.text === "2") caret = pos; });
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, caret) });
  const after = (...args) => { const tr = moveLine(state, 0, ...args); return tr && [texts(tr.doc.firstChild), tr.selection.$head.parent.textContent]; };
  assert.deepStrictEqual(after("row", 1, 2), [["abc", "456", "123"], "2"]);
  assert.deepStrictEqual(after("col", 0, 2), [["bca", "231", "564"], "2"]);
  assert.deepStrictEqual(after("col", 1, 0), [["bac", "213", "546"], "2"]);
  for (const args of [["row", 1, 0], ["row", 0, 1], ["row", 2, 3], ["col", 0, 0], ["col", 0, -1]]) assert.strictEqual(after(...args), null, args.join());

  const merged = schema.nodeFromJSON(table([cell("A", "tableCell", { rowspan: 2 }), cell("B")], [cell("C")], [cell("D", "tableCell", { colspan: 2 })]));
  const split = tidy(merged, schema.nodes).table;
  assert.deepStrictEqual(texts(split), ["AB", "C", "D"]);
  assert.strictEqual(split.child(1).child(1).textContent, "C", "C stays in its column");
  assert.strictEqual(split.firstChild.firstChild.type.name, "tableHeader");
  assert.strictEqual(tidy(split, schema.nodes), null);
});
test("sticky notes: a load that dropped text is caught, formatting alone is not", () => {
  assert.strictEqual(md.isLossyLoad("**bold** and _it_\n- item", "bold and it\n\nitem"), false);
  assert.strictEqual(md.isLossyLoad("a | b\n--|--\n1 | 2", "a | b"), true);
  assert.strictEqual(md.isLossyLoad("caf&eacute; &amp; tea", "caf&eacute; & tea"), false);
});
test("sticky notes: the bundled editor is loaded by the note window and needs no eval", () => {
  const html = fs.readFileSync(path.join(__dirname, "../renderer/sticky.html"), "utf8");
  assert.match(html, /<script src="vendor\/sticky-editor\.js"><\/script>\s*<script src="sticky\.js">/);
  const bundle = fs.readFileSync(path.join(__dirname, "../renderer/vendor/sticky-editor.js"), "utf8");
  assert.match(bundle, /window\.StickyEditor=/);
  assert.doesNotMatch(bundle, /\beval\(|new Function\(/, "the page's CSP forbids eval");
  assert.ok(fs.existsSync(path.join(__dirname, "../renderer/vendor/THIRD-PARTY-NOTICES.txt")), "the bundled packages' licences ship with it");
});

test("to-do snooze: shown again when its time comes, dropped once done, deleted or rescheduled", () => {
  const { dueSnoozes, reminderKey } = require("../src/todo-model");
  const due = { date: "2026-12-28", time: "15:00" };
  const child = { id: "c", text: "c", due }, list = [{ id: "a", text: "a", due }, { id: "p", text: "p", children: [child] }, { id: "d", text: "d", due, done: true }, { id: "r", text: "r", due: { ...due, time: "18:00" } }];
  const snoozed = { [reminderKey(list[0])]: 2000, [reminderKey(child)]: 1000, [reminderKey(list[2])]: 1000, "gone|2026-12-28|15:00": 1000, "r|2026-12-28|15:00": 1000 };
  const r = dueSnoozes(list, 1500, snoozed);
  assert.deepStrictEqual(r.due.map(t => t.id), ["c"]);
  assert.deepStrictEqual(r.keep, { [reminderKey(list[0])]: 2000 });
});
