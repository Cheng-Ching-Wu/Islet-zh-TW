const test = require("node:test");
const assert = require("node:assert");
const { dueToday, eventDay, minutesLeft } = require("../src/today");

// 2026-12-10 14:30 local time
const now = new Date(2026, 11, 10, 14, 30);

test("today: open tasks due today or earlier, overdue first, timed before date-only", () => {
  const list = [
    { id: "a", text: "later today", due: { date: "2026-12-10", time: "18:00" } },
    { id: "b", text: "any time today", due: { date: "2026-12-10" } },
    { id: "c", text: "yesterday", due: { date: "2026-12-09" } },
    { id: "d", text: "this morning", due: { date: "2026-12-10", time: "09:00" } },
    { id: "e", text: "tomorrow", due: { date: "2026-12-11" } },
    { id: "f", text: "no deadline" },
    { id: "g", text: "done", done: true, due: { date: "2026-12-10" } },
  ];
  const items = dueToday(list, now);
  assert.deepStrictEqual(items.map(i => i.text), ["yesterday", "this morning", "later today", "any time today"]);
  assert.deepStrictEqual(items.map(i => i.state), ["overdue", "overdue", "today", "today"]);
});

test("today: subtasks with a deadline are listed with their task, done ones and those of a done task are not", () => {
  const list = [
    { id: "t1", text: "Trip", children: [
      { id: "s1", text: "Book train", due: { date: "2026-12-10", time: "12:00" } },
      { id: "s2", text: "Pack", done: true, due: { date: "2026-12-10" } },
      { id: "s3", text: "Hotel", due: { date: "2026-12-12" } },
    ] },
    { id: "t2", text: "Closed", done: true, children: [{ id: "s4", text: "Hidden", due: { date: "2026-12-10" } }] },
  ];
  assert.deepStrictEqual(dueToday(list, now), [
    { taskId: "t1", childId: "s1", text: "Book train", parent: "Trip", due: { date: "2026-12-10", time: "12:00" }, state: "overdue" },
  ]);
});

test("today: a bad deadline or a bad list is skipped instead of throwing", () => {
  assert.deepStrictEqual(dueToday(null, now), []);
  assert.deepStrictEqual(dueToday([null, { id: "x", text: "bad", due: { date: "10/12" } }, { id: "y", text: "bad", children: "no" }], now), []);
});

test("today: the next event is placed on today or tomorrow", () => {
  assert.strictEqual(eventDay(null, now), null);
  assert.strictEqual(eventDay({ title: "Stand-up", start: new Date(2026, 11, 10, 16, 0).getTime() }, now), "today");
  assert.strictEqual(eventDay({ title: "Review", start: new Date(2026, 11, 11, 9, 0).getTime() }, now), "tomorrow");
  // started 5 minutes ago still shows; 10 minutes or more ago doesn't
  assert.strictEqual(eventDay({ title: "Call", start: new Date(2026, 11, 10, 14, 25).getTime() }, now), "today");
  assert.strictEqual(eventDay({ title: "Call", start: new Date(2026, 11, 10, 14, 20).getTime() }, now), null);
});

test("today: timer minutes round up while running and are 0 once it is over", () => {
  assert.strictEqual(minutesLeft(now.getTime() + 61000, now.getTime()), 2);
  assert.strictEqual(minutesLeft(now.getTime() + 1000, now.getTime()), 1);
  assert.strictEqual(minutesLeft(now.getTime() - 1000, now.getTime()), 0);
  assert.strictEqual(minutesLeft(0, now.getTime()), 0);
});

// the panel itself (renderer/today-panel.js) on a stand-in DOM: rows, the summary, checking off, the event and the timer
test("today panel: lists what is due, checks off through TodoPanel, shows the event and the running timer", async () => {
  const fs = require("fs"), path = require("path"), vm = require("vm");
  const source = fs.readFileSync(path.join(__dirname, "../renderer/today-panel.js"), "utf8");
  const el = () => ({ style: {}, dataset: {}, children: [], hidden: false, textContent: "", title: "", attrs: {}, classList: { toggle() {} },
    setAttribute(k, v) { this.attrs[k] = v; }, append(...c) { this.children.push(...c); }, replaceChildren(...c) { this.children = c; } });
  const nodes = {}, $ = id => (nodes[id] ||= el());
  const toggled = [], listeners = {};
  const list = [
    { id: "t1", text: "Pay bill", due: { date: "2026-12-09" } },
    { id: "t2", text: "Call", due: { date: "2026-12-10", time: "16:00" } },
    { id: "t3", text: "Later", due: { date: "2026-12-20" } },
  ];
  const I18N = { locale: () => "en", tr: (s, v) => v ? s.replace(/\{(\w+)\}/g, (_, k) => v[k]) : s };
  const bridge = { focusStats: async () => "Today 25m", onCalendar: fn => { listeners.calendar = fn; }, onTimer: fn => { listeners.timer = fn; }, onLang: () => {}, onTimerDone: () => {} };
  const TodoPanel = { list: () => list, toggle: async (taskId, childId) => { toggled.push([taskId, childId]); return true; } };
  const RealDate = Date, fixed = new RealDate(2026, 11, 10, 14, 30).getTime();
  class FixedDate extends RealDate { constructor(...a) { super(...(a.length ? a : [fixed])); } static now() { return fixed; } }
  const window = { I18N, bridge, TodoPanel, Today: require("../src/today") };
  vm.runInNewContext(source, { window, document: { createElement: el, getElementById: $ }, Date: FixedDate, setTimeout, setInterval: () => 0 });
  const shown = [];
  window.TodayPanel.connect({
    event: () => ({ title: "Stand-up", start: new RealDate(2026, 11, 10, 15, 0).getTime() }),
    timer: () => ({ end: fixed + 20 * 60000, label: "Focus 1/4" }),
    show: id => shown.push(id),
  });
  $("todayPanel").hidden = false;
  await window.TodayPanel.open();
  const rows = nodes.todayTasks.children.map(li => li.children[0]);
  assert.deepStrictEqual(rows.map(r => r.children[1].children[0].textContent), ["Pay bill", "Call"]);
  assert.strictEqual(nodes.todaySum.textContent, "1 overdue · 1 due today");
  assert.strictEqual(rows[1].children[1].children[1].textContent, "16:00");
  assert.match(nodes.todayEvent.textContent, /Stand-up$/);
  assert.strictEqual(nodes.todayTimer.textContent, "Focus 1/4: 20 min left");
  assert.strictEqual(nodes.todayFocusLine.textContent, "Today 25m");
  await rows[0].children[0].onclick();
  assert.deepStrictEqual(toggled, [["t1", null]]);
  rows[1].children[1].children[0].onclick();
  nodes.todayFocus.onclick();
  assert.deepStrictEqual(shown, ["todoPanel", "timerPanel"]);
  assert.strictEqual(TodoPanel.changed, window.TodayPanel.changed, "the to-do list tells the panel when it changes");
});
