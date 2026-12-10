// "Today" overview (zh-TW fork): what is due today, the next calendar event and the day's focus.
// Shared by the notch (window.Today, renderer/today-panel.js) and the tests.
(function (root) {
  const model = typeof module === "object" && module.exports ? require("./todo-model") : root.TodoModel;
  const pad = n => String(n).padStart(2, "0");
  const ymd = d => `${String(d.getFullYear()).padStart(4, "0")}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  // open tasks and subtasks whose deadline is today or has passed: overdue first, then by date and time,
  // date-only ones after the timed ones of the same day. A subtask carries its task's text as parent.
  function dueToday(list, now = new Date()) {
    const today = ymd(now), out = [];
    for (const task of Array.isArray(list) ? list : []) {
      if (!task || task.done) continue;
      const add = (item, parent) => {
        const due = model.deadline(item?.due);
        if (!item || item.done || !due || due.date > today) return;
        out.push({ taskId: task.id, childId: parent ? item.id : null, text: item.text, parent: parent ? parent.text : "", due, state: model.deadlineState(due, now) });
      };
      add(task, null);
      for (const child of Array.isArray(task.children) ? task.children : []) add(child, task);
    }
    const sortKey = item => `${item.state === "overdue" ? 0 : 1}|${item.due.date}|${item.due.time || "99:99"}`;
    return out.sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  }

  // the next event as notch.js keeps it ({ title, start, link }), placed against today:
  // "today" or "tomorrow", null when there is none or it has already started over 10 minutes ago
  function eventDay(event, now = new Date()) {
    if (!event || !Number.isFinite(event.start) || now.getTime() >= event.start + 10 * 60000) return null;
    const day = ymd(new Date(event.start));
    if (day === ymd(now)) return "today";
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    return day === ymd(tomorrow) ? "tomorrow" : null;
  }

  // whole minutes left on a running timer, rounded up so it never shows 0 while running
  const minutesLeft = (end, now = Date.now()) => end > now ? Math.ceil((end - now) / 60000) : 0;

  const api = { dueToday, eventDay, minutesLeft };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Today = api;
})(globalThis);
