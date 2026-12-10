// Date-only deadlines follow the local calendar day. A time is optional.
(function (root) {
  function deadline(value) {
    const date = value?.date;
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith("0000")) return null;
    const parsed = new Date(date + "T00:00:00Z");
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return null;
    const time = typeof value.time === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value.time) ? value.time : "";
    return { date, time };
  }

  const pad = value => String(value).padStart(2, "0");
  function deadlineState(value, now = new Date()) {
    const today = `${String(now.getFullYear()).padStart(4, "0")}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    if (value.date < today || (value.date === today && value.time && value.time < `${pad(now.getHours())}:${pad(now.getMinutes())}`)) return "overdue";
    return value.date === today ? "today" : "upcoming";
  }

  // doneAt: when the task was checked off; an already-done task keeps its time, reopening clears it
  const mark = (item, done, now) => ({ ...item, done, doneAt: done ? (item.done && item.doneAt) || now : null });
  function setDone(task, childId, done, now = Date.now()) {
    const children = task.children || [];
    if (!childId) return { ...mark(task, done, now), children: done ? children.map(child => mark(child, true, now)) : children };
    if (!children.some(child => child.id === childId)) return task;
    return { ...mark(task, done && task.done, now), children: children.map(child => child.id === childId ? mark(child, done, now) : child) };
  }

  // Reminders (settings): a deadline with a time `lead` minutes before it, a date-only one at `time` that day.
  // One per task and deadline (key). A deadline more than a day past gets none, so an old list stays quiet.
  const LATE_MS = 24 * 3600000, REMIND = { lead: 15, time: "09:00" };
  const at = (due, hours, minutes, days = 0) => {
    const [y, m, d] = due.date.split("-").map(Number);
    return new Date(y, m - 1, d + days, hours, minutes).getTime();
  };
  const dueEnd = due => due.time ? at(due, ...due.time.split(":").map(Number)) : at(due, 0, 0, 1);
  const reminderAt = (due, { lead, time } = REMIND) => due.time ? dueEnd(due) - lead * 60000 : at(due, ...time.split(":").map(Number));
  const reminderKey = task => `${task.id}|${task.due.date}|${task.due.time}`;
  function dueReminders(list, now, sent, settings = REMIND) {
    const out = [];
    const visit = task => {
      if (task.done || !task.due || sent.has(reminderKey(task))) return;
      if (now >= reminderAt(task.due, settings) && now < dueEnd(task.due) + LATE_MS) out.push(task);
    };
    for (const task of list) { visit(task); (task.children || []).forEach(visit); }
    return out;
  }

  const api = { deadline, deadlineState, setDone, reminderAt, reminderKey, dueReminders };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TodoModel = api;
})(globalThis);
