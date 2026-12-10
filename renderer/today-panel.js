// "Today" panel (zh-TW fork): to-dos due today or overdue (check them off here), the next calendar event,
// and today's focus time with the running timer. The sorting is src/today.js; checking off goes through
// TodoPanel so it shares the to-do list's save queue. notch.js calls connect() once with its state.
(() => {
  const $ = id => document.getElementById(id);
  const tr = (text, vars) => window.I18N.tr(text, vars);
  const locale = () => window.I18N.locale();
  const make = (tag, props) => Object.assign(document.createElement(tag), props);
  const time = ms => new Date(ms).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" });
  // event(): notch.js's next event; timer(): { end, label } while a timer runs; show(id): open a panel
  let ctx = { event: () => null, timer: () => null, show: () => {} };
  let focusLine = "";
  const shown = () => !$("todayPanel").hidden;

  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  // due today: its time, or "Today"; overdue: since what time today, or since which day
  function dueText(item, now) {
    if (item.state !== "overdue") return item.due.time || tr("Today");
    const date = item.due.date === ymd(now) ? item.due.time
      : new Date(item.due.date + "T00:00:00Z").toLocaleDateString(locale(), { month: "short", day: "numeric", timeZone: "UTC" });
    return tr("Overdue · {date}", { date });
  }

  function taskRow(item, now) {
    const li = make("li", { className: "todo-group" });
    const row = make("div", { className: "todo" });
    const check = make("button", { type: "button", className: "tcheck", title: tr("Mark done") });
    check.setAttribute("role", "checkbox");
    check.setAttribute("aria-checked", "false");
    check.setAttribute("aria-label", tr("Mark “{text}” done", { text: item.text }));
    check.onclick = async () => {
      check.disabled = true;
      if (!await window.TodoPanel.toggle(item.taskId, item.childId)) check.disabled = false;
    };
    const label = make("div", { className: "tlabel" });
    const text = make("span", { className: "ttext", textContent: item.text, title: tr("Open to-do") });
    text.onclick = () => ctx.show("todoPanel");
    label.append(text);
    if (item.parent) label.append(make("small", { className: "today-parent", textContent: item.parent }));
    const when = make("small", { className: "tdue", textContent: dueText(item, now) });
    when.dataset.state = item.state;
    label.append(when);
    row.append(check, label);
    li.append(row);
    return li;
  }

  function drawTasks(now) {
    const items = window.Today.dueToday(window.TodoPanel.list(), now);
    const overdue = items.filter(item => item.state === "overdue").length, today = items.length - overdue;
    $("todaySum").textContent = !items.length ? tr("Nothing due today")
      : [overdue && tr("{n} overdue", { n: overdue }), today && tr("{n} due today", { n: today })].filter(Boolean).join(" · ");
    $("todaySum").dataset.state = overdue ? "overdue" : "";
    $("todayTasks").replaceChildren(...items.map(item => taskRow(item, now)));
  }

  function drawEvent(now) {
    const event = ctx.event(), day = window.Today.eventDay(event, now), el = $("todayEvent");
    el.classList.toggle("muted", !day);
    if (!day) { el.textContent = tr("No more events today"); el.title = ""; return; }
    const when = day === "today" ? time(event.start) : tr("Tomorrow {time}", { time: time(event.start) });
    el.textContent = tr("{when} · {title}", { when, title: event.title });
    el.title = el.textContent;
  }

  function drawFocus(now) {
    const timer = ctx.timer(), left = timer ? window.Today.minutesLeft(timer.end, now.getTime()) : 0;
    $("todayTimer").hidden = !left;
    if (left) $("todayTimer").textContent = tr("{label}: {n} min left", { label: timer.label, n: left });
    $("todayFocusLine").textContent = focusLine || tr("No focus time yet today");
  }

  function draw() {
    const now = new Date();
    $("todayDate").textContent = now.toLocaleDateString(locale(), { weekday: "long", month: "long", day: "numeric" });
    drawTasks(now);
    drawEvent(now);
    drawFocus(now);
  }
  async function open() {
    draw();
    focusLine = await window.bridge.focusStats();
    drawFocus(new Date());
  }

  // redrawn when what it shows changes; notch.js updates its own state first, hence the next tick
  const later = () => setTimeout(() => { if (shown()) draw(); });
  window.bridge.onCalendar(later);
  window.bridge.onTimer(later);
  window.bridge.onLang?.(later);
  window.bridge.onTimerDone?.(() => setTimeout(() => { if (shown()) open(); }));
  setInterval(() => { if (shown()) draw(); }, 30000);
  $("todayOpenTodo").onclick = () => ctx.show("todoPanel");
  $("todayFocus").onclick = () => ctx.show("timerPanel");

  window.TodayPanel = {
    open, draw,
    connect(next) { ctx = { ...ctx, ...next }; },
    changed: () => { if (shown()) draw(); },
  };
  window.TodoPanel.changed = window.TodayPanel.changed;
})();
